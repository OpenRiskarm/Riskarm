import { D1_MAX_VALUE_BYTES, FLOW_STEPS_MAX, VERSION_CONFLICT } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { domainRoles, domains, endpoints, flows } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { domains as domainsRouter } from "../domains";
import { flows as flowsRouter } from "./index";

const DELETED_AT = "2026-01-01T00:00:00.000Z";

async function setup() {
  const { app, db, sqlite } = createTestApp({
    routes: { "/api/domains": domainsRouter, "/api/flows": flowsRouter },
  });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domains).values([
    { id: 1, name: "対象", url: "https://example.com" },
    { id: 2, name: "別ドメイン" },
    { id: 3, name: "削除済み", deleted: true, deletedAt: DELETED_AT },
  ]);
  await db.insert(endpoints).values([
    { id: 1, domainId: 1, method: "POST", path: "/cart" },
    { id: 2, domainId: 1, method: "POST", path: "/checkout" },
    { id: 3, domainId: 2, method: "GET", path: "/other" },
    { id: 4, domainId: 1, method: "GET", path: "/old", deleted: true, deletedAt: DELETED_AT },
  ]);
  await db.insert(domainRoles).values([
    { id: 1, domainId: 1, name: "一般", sortOrder: 0 },
    { id: 2, domainId: 2, name: "別ドメインのロール", sortOrder: 0 },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, body?: unknown, headers = member) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const create = (body: Record<string, unknown>, domainId = 1) =>
    send("POST", `/api/domains/${domainId}/flows`, { name: "購入", ...body });
  const list = async (query = "", headers = member) =>
    readJson(await send("GET", `/api/domains/1/flows${query}`, undefined, headers));
  return { db, sqlite, member, admin, send, create, list };
}

const stepEndpointIds = (flow: { steps: { endpoint: { id: number } | null }[] }) =>
  flow.steps.map((step) => step.endpoint?.id ?? null);

describe("POST /api/domains/:domainId/flows", () => {
  it("ステップを送った順に保存し、エンドポイントのオリジンをドメインの URL で補う", async () => {
    const { create } = await setup();
    const res = await create({
      steps: [
        { content: "カートに入れる", endpointId: 1, roleId: 1 },
        { content: "確認メールを受け取る" },
        { content: "購入を確定する", endpointId: 2 },
      ],
    });
    expect(res.status).toBe(201);
    const body = await readJson(res);
    expect(body).toMatchObject({ domainId: 1, name: "購入", version: 1, deleted: false });
    expect(body.steps).toEqual([
      {
        content: "カートに入れる",
        endpoint: {
          id: 1,
          method: "POST",
          origin: "https://example.com",
          path: "/cart",
          deleted: false,
        },
        role: { id: 1, name: "一般", deleted: false },
      },
      { content: "確認メールを受け取る", endpoint: null, role: null },
      expect.objectContaining({ content: "購入を確定する", role: null }),
    ]);
  });

  it.each([
    ["別ドメインのエンドポイント", { endpointId: 3 }],
    ["削除済みのエンドポイント", { endpointId: 4 }],
    ["別ドメインのロール", { roleId: 2 }],
  ])("%sは 400", async (_, step) => {
    const { create } = await setup();
    expect((await create({ steps: [step] })).status).toBe(400);
  });

  it("本文が空白だけでエンドポイントもロールも無いステップは保存しない", async () => {
    const { create } = await setup();
    const res = await create({
      steps: [{ content: " \n" }, { content: "", roleId: 1 }, { content: "購入を確定する" }],
    });
    expect(res.status).toBe(201);
    const body = await readJson(res);
    expect(body.steps.map((step: { content: string }) => step.content)).toEqual([
      "",
      "購入を確定する",
    ]);
  });

  it("ステップの合計が D1 の値の上限を超えると、保存に合う理由で 400", async () => {
    const { create } = await setup();
    const content = "あ".repeat(Math.ceil(D1_MAX_VALUE_BYTES / 3 / FLOW_STEPS_MAX) + 1);
    const res = await create({
      steps: Array.from({ length: FLOW_STEPS_MAX }, () => ({ content })),
    });
    expect(res.status).toBe(400);
    expect((await readJson(res)).error).toMatch(/^ステップの合計が大きすぎます/);
  });

  it("削除済みドメインには作成できない", async () => {
    const { create } = await setup();
    expect((await create({}, 3)).status).toBe(404);
  });
});

describe("PUT /api/flows/:id", () => {
  it("ステップを丸ごと置き換え、並べ替えを保存する", async () => {
    const { create, send } = await setup();
    const { id } = await readJson(
      await create({ steps: [{ endpointId: 1 }, { endpointId: 2 }, { content: "メール" }] }),
    );
    const res = await send("PUT", `/api/flows/${id}`, {
      name: "購入（改）",
      description: "説明",
      version: 1,
      steps: [{ endpointId: 2 }, { endpointId: 1 }],
    });
    expect(res.status).toBe(200);
    const body = await readJson(res);
    expect(body).toMatchObject({ name: "購入（改）", description: "説明", version: 2 });
    expect(stepEndpointIds(body)).toEqual([2, 1]);
    expect(stepEndpointIds(await readJson(await send("GET", `/api/flows/${id}`)))).toEqual([2, 1]);
  });

  it("version が古ければ 409 にし、ステップも書き換えない", async () => {
    const { create, send } = await setup();
    const { id } = await readJson(await create({ steps: [{ endpointId: 1 }] }));
    const update = (version: number, endpointId: number) =>
      send("PUT", `/api/flows/${id}`, { name: "購入", version, steps: [{ endpointId }] });
    expect((await update(1, 2)).status).toBe(200);
    const conflict = await update(1, 1);
    expect(conflict.status).toBe(409);
    expect(await readJson(conflict)).toEqual(VERSION_CONFLICT);
    const current = await readJson(await send("GET", `/api/flows/${id}`));
    expect(current.version).toBe(2);
    expect(stepEndpointIds(current)).toEqual([2]);
  });

  it("紐付けた後に削除されたエンドポイントはそのまま保存でき、別の削除済みのものは拒否する", async () => {
    const { db, create, send } = await setup();
    const { id } = await readJson(await create({ steps: [{ endpointId: 1 }] }));
    await db
      .update(endpoints)
      .set({ deleted: true, deletedAt: DELETED_AT })
      .where(eq(endpoints.id, 1));
    const update = (endpointId: number, version: number) =>
      send("PUT", `/api/flows/${id}`, { name: "購入", version, steps: [{ endpointId }] });
    const kept = await update(1, 1);
    expect(kept.status).toBe(200);
    expect((await readJson(kept)).steps[0].endpoint).toMatchObject({ id: 1, deleted: true });
    expect((await update(4, 2)).status).toBe(400);
  });

  it("一般ユーザーは、取得の後に削除された遷移フローを更新できない", async () => {
    const { db, sqlite, create, send } = await setup();
    const { id } = await readJson(await create({ steps: [{ endpointId: 1 }] }));
    // 権限の判定で読んだ後、更新の batch の前に削除される（version は変わらない）
    const prepare = sqlite.prepare.bind(sqlite);
    vi.spyOn(sqlite, "prepare").mockImplementation((statement: string) => {
      if (/^delete from "flow_steps"/i.test(statement)) {
        prepare(`UPDATE flows SET deleted = 1 WHERE id = ${id}`).run();
      }
      return prepare(statement);
    });
    const res = await send("PUT", `/api/flows/${id}`, { name: "変更", version: 1, steps: [] });
    expect(res.status).toBe(409);
    const [row] = await db.select().from(flows).where(eq(flows.id, id));
    expect(row).toMatchObject({ name: "購入", version: 1 });
  });

  it("別ドメインのロールは拒否する", async () => {
    const { create, send } = await setup();
    const { id } = await readJson(await create({}));
    const res = await send("PUT", `/api/flows/${id}`, {
      name: "購入",
      version: 1,
      steps: [{ roleId: 2 }],
    });
    expect(res.status).toBe(400);
  });
});

describe("DELETE と PUT /api/flows/:id/restore", () => {
  it("管理者だけが削除と復元をでき、削除済みは一般ユーザーに見せない", async () => {
    const { create, send, list, member, admin } = await setup();
    const { id } = await readJson(await create({}));

    expect((await send("DELETE", `/api/flows/${id}`, undefined, member)).status).toBe(403);
    expect((await send("DELETE", `/api/flows/${id}`, undefined, admin)).status).toBe(200);
    expect(await list()).toEqual([]);
    expect((await send("GET", `/api/flows/${id}`)).status).toBe(404);
    expect((await send("GET", "/api/domains/1/flows?deleted=include")).status).toBe(403);
    expect(await list("?deleted=include", admin)).toMatchObject([{ id, deleted: true }]);

    expect((await send("PUT", `/api/flows/${id}/restore`, undefined, member)).status).toBe(403);
    const restored = await send("PUT", `/api/flows/${id}/restore`, undefined, admin);
    expect(restored.status).toBe(200);
    expect(await readJson(restored)).toMatchObject({ id, deleted: false, deletedAt: null });
    expect(await list()).toMatchObject([{ id }]);
  });
});
