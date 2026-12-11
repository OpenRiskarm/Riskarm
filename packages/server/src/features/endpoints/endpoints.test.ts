import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { authzSplitEndpoints, domains, endpoints } from "../../db/schema";
import {
  createMockNotifications,
  createTestApp,
  getAuthHeader,
  readJson,
} from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { explainQueryPlan } from "../../test/test-db";
import { domains as domainsRouter } from "../domains";
import { endpoints as endpointsRouter } from "./index";

async function setup() {
  const notifications = createMockNotifications();
  const { app, db, sqlite } = createTestApp({
    routes: { "/api/domains": domainsRouter, "/api/endpoints": endpointsRouter },
    notifications,
  });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domains).values([
    { id: 1, name: "対象", url: "https://example.com" },
    { id: 2, name: "削除済み", deleted: true, deletedAt: "2026-01-01T00:00:00.000Z" },
  ]);
  await db.insert(endpoints).values([
    { id: 1, domainId: 1, method: "POST", path: "/login", description: "ログイン" },
    { id: 2, domainId: 1, method: "GET", path: "/users/{id}", description: "利用者詳細" },
    { id: 3, domainId: 1, method: "DELETE", path: "/users/{id}" },
    {
      id: 4,
      domainId: 1,
      method: "GET",
      path: "/old",
      deleted: true,
      deletedAt: "2026-01-01T00:00:00.000Z",
    },
    { id: 5, domainId: 2, method: "GET", path: "/" },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { app, db, sqlite, notifications, member, admin, send };
}

describe("GET /api/domains/:domainId/endpoints", () => {
  it("未認証は 401", async () => {
    const { app } = await setup();
    expect((await app.request("/api/domains/1/endpoints")).status).toBe(401);
  });

  it("削除済みを除いたページング一覧を返し、メソッドは意味の順に並べる", async () => {
    const { app, member } = await setup();
    const res = await app.request("/api/domains/1/endpoints?sort=method&pageSize=25", {
      headers: member,
    });
    expect(res.status).toBe(200);
    const body = await readJson(res);
    expect(body.total).toBe(3);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(25);
    expect(body.items.map((e: { id: number }) => e.id)).toEqual([2, 1, 3]);
  });

  it("q でパスと説明を部分一致検索する", async () => {
    const { app, member } = await setup();
    const res = await app.request(`/api/domains/1/endpoints?q=${encodeURIComponent("ログ")}`, {
      headers: member,
    });
    expect((await readJson(res)).items.map((e: { id: number }) => e.id)).toEqual([1]);

    const filtered = await app.request("/api/domains/1/endpoints?method=GET&path=users", {
      headers: member,
    });
    expect((await readJson(filtered)).items.map((e: { id: number }) => e.id)).toEqual([2]);

    const byDescription = await app.request(
      `/api/domains/1/endpoints?description=${encodeURIComponent("利用者")}`,
      { headers: member },
    );
    expect((await readJson(byDescription)).items.map((e: { id: number }) => e.id)).toEqual([2]);
  });

  it("origin・parameters・source で検索し、origin が空の行はドメインの URL のオリジンで照合する", async () => {
    const { app, db, member } = await setup();
    // URL のパスはオリジンに含まれないので、origin が空の行の照合に使わない
    await db.update(domains).set({ url: "https://example.com/base" }).where(eq(domains.id, 1));
    await db.insert(endpoints).values([
      {
        id: 10,
        domainId: 1,
        origin: "https://api.example.com",
        method: "GET",
        path: "/a",
        parameters: [{ name: "user_id", in: "query", required: false }],
        source: "openapi",
      },
      {
        id: 11,
        domainId: 1,
        origin: "https://other.test",
        method: "GET",
        path: "/b",
        parameters: [{ name: "userXid", in: "query", required: false }],
        source: "har",
      },
    ]);
    const ids = async (query: string) => {
      const res = await app.request(`/api/domains/1/endpoints?${query}`, { headers: member });
      expect(res.status, query).toBe(200);
      return (await readJson(res)).items
        .map((e: { id: number }) => e.id)
        .sort((a: number, b: number) => a - b);
    };

    expect(await ids("origin=EXAMPLE.COM")).toEqual([1, 2, 3, 10]);
    expect(await ids("origin=other")).toEqual([11]);
    expect(await ids("origin=base")).toEqual([]);
    expect(await ids("parameters=name")).toEqual([]);
    expect(await ids("parameters=user_id")).toEqual([10]);
    expect(await ids("source=har")).toEqual([11]);
    expect(
      (await app.request("/api/domains/1/endpoints?source=unknown", { headers: member })).status,
    ).toBe(400);
  });

  it("deleted=include は管理者だけが有効な行と削除済みの行を合わせて取得できる", async () => {
    const { app, member, admin } = await setup();
    expect(
      (await app.request("/api/domains/1/endpoints?deleted=include", { headers: member })).status,
    ).toBe(403);
    expect(
      (await app.request("/api/domains/1/endpoints?deleted=only", { headers: admin })).status,
    ).toBe(400);

    const list = async (search: string) => {
      const res = await app.request(`/api/domains/1/endpoints?deleted=include&${search}`, {
        headers: admin,
      });
      const body = await readJson(res);
      return { total: body.total, ids: body.items.map((e: { id: number }) => e.id) };
    };
    // 既定の並び（パス → メソッド）に削除済みの行も入り、件数にも数える
    expect(await list("")).toEqual({ total: 4, ids: [1, 4, 2, 3] });
    // 削除日時の降順では削除済みが先頭、削除日時の無い行は末尾に既定の並びで続く
    expect(await list("sort=deletedAt&order=desc")).toEqual({ total: 4, ids: [4, 1, 2, 3] });
    // 範囲外のページで数え直す件数にも削除済みを含める
    expect(await list("page=2")).toEqual({ total: 4, ids: [] });
    expect(await list(`q=${encodeURIComponent("/old")}`)).toEqual({ total: 1, ids: [4] });
    expect(await list("method=GET")).toEqual({ total: 2, ids: [4, 2] });
  });

  // D1 は読んだ行の数で課金されるので、他のドメインの行を読まない
  it("deleted=include は domain_id の索引から読む", async () => {
    const { app, sqlite, admin } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");
    await app.request("/api/domains/1/endpoints?deleted=include", { headers: admin });
    const statement = prepare.mock.calls
      .map(([sql]) => sql)
      .find((sql) => /from "endpoints"/.test(sql));
    prepare.mockRestore();
    if (!statement) throw new Error("endpoints を読む文がありません");
    const plan = explainQueryPlan(sqlite, statement);
    expect(plan).toContain(
      "SEARCH endpoints USING INDEX endpoints_domain_id_deleted_idx (domain_id=?)",
    );
    expect(plan.join("\n")).not.toMatch(/SCAN endpoints/);
  });

  it("削除済みドメインは一般ユーザーには 404、管理者には一覧を返す", async () => {
    const { app, member, admin } = await setup();
    expect((await app.request("/api/domains/2/endpoints", { headers: member })).status).toBe(404);
    const res = await app.request("/api/domains/2/endpoints", { headers: admin });
    expect((await readJson(res)).total).toBe(1);
  });
});

describe("GET /api/domains/:domainId/endpoints/options", () => {
  it("有効なエンドポイントの id と表示名、重複判定のキー、認可の分割を返す", async () => {
    const { app, db, member } = await setup();
    await db.insert(authzSplitEndpoints).values({ endpointId: 2 });
    const res = await app.request("/api/domains/1/endpoints/options", { headers: member });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toEqual([
      {
        id: 1,
        label: "POST https://example.com/login",
        method: "POST",
        origin: "",
        path: "/login",
        split: false,
      },
      {
        id: 2,
        label: "GET https://example.com/users/{id}",
        method: "GET",
        origin: "",
        path: "/users/{id}",
        split: true,
      },
      {
        id: 3,
        label: "DELETE https://example.com/users/{id}",
        method: "DELETE",
        origin: "",
        path: "/users/{id}",
        split: false,
      },
    ]);
  });
});

describe("POST /api/domains/:domainId/endpoints", () => {
  it("メソッド・パス・オリジンを正規化して作成する", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints", member, {
      method: "patch",
      path: "items/:itemId/?x=1",
      origin: "HTTPS://API.Example.com:443/v1",
    });
    expect(res.status).toBe(201);
    expect(await readJson(res)).toMatchObject({
      domainId: 1,
      method: "PATCH",
      path: "/items/{itemId}",
      origin: "https://api.example.com",
      source: "manual",
      version: 1,
      label: "PATCH https://api.example.com/items/{itemId}",
    });
  });

  it("ドメインの URL と同じオリジンは空文字で保存し、既存の行と重複させない", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints", member, {
      method: "POST",
      path: "/login",
      origin: "https://EXAMPLE.com",
    });
    expect(res.status).toBe(409);

    const created = await send("POST", "/api/domains/1/endpoints", member, {
      method: "GET",
      path: "/same-origin",
      origin: "https://example.com",
    });
    expect(await readJson(created)).toMatchObject({ origin: "" });
  });

  it("同じキーの有効なエンドポイントがあれば 409", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints", member, {
      method: "post",
      path: "/login/",
    });
    expect(res.status).toBe(409);
  });

  it("削除済みのエンドポイントと同じキーは作成できる", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints", member, {
      method: "GET",
      path: "/old",
    });
    expect(res.status).toBe(201);
  });

  it("削除済みドメインには作成できない", async () => {
    const { admin, send } = await setup();
    const res = await send("POST", "/api/domains/2/endpoints", admin, {
      method: "GET",
      path: "/x",
    });
    expect(res.status).toBe(404);
  });

  it("http(s) でないオリジンは 400", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints", member, {
      method: "GET",
      path: "/x",
      origin: "ftp://example.com",
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/domains/:domainId/endpoints/import", () => {
  it("既存とインポートするデータ内の重複を除いて登録し、件数を返して通知する", async () => {
    const { member, send, db, notifications } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints/import", member, {
      endpoints: [
        { method: "POST", path: "/login", source: "openapi" },
        {
          method: "GET",
          path: "/items",
          source: "openapi",
          parameters: [{ name: "q", in: "query" }],
        },
        { method: "get", path: "/items/", source: "openapi" },
        { method: "GET", path: "/items", origin: "https://cdn.example.com", source: "har" },
        // ドメインの URL と同じオリジンは空文字と同じキーになる
        { method: "POST", path: "/login", origin: "https://example.com", source: "har" },
      ],
    });
    expect(res.status).toBe(201);
    expect(await readJson(res)).toEqual({ created: 2, skipped: 3 });

    const rows = await db.select().from(endpoints).where(eq(endpoints.path, "/items"));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.origin === "")).toMatchObject({
      source: "openapi",
      description: "",
      parameters: [{ name: "q", in: "query", required: false }],
      version: 1,
      deleted: false,
    });

    expect("events" in notifications && notifications.events).toContainEqual({
      kind: "endpoint.bulkImported",
      actor: "member",
      domain: { id: 1, name: "対象" },
      created: 2,
      skipped: 3,
    });
  });

  it("件数に関わらずバインド数が一定の単一の INSERT で登録する", async () => {
    const countImportBindings = async (count: number) => {
      const { member, send, sqlite } = await setup();
      const prepare = vi.spyOn(sqlite, "prepare");
      const res = await send("POST", "/api/domains/1/endpoints/import", member, {
        endpoints: Array.from({ length: count }, (_, i) => ({
          method: "GET",
          path: `/bulk/${i}`,
          source: "har",
        })),
      });
      expect(await readJson(res)).toEqual({ created: count, skipped: 0 });
      const inserts = prepare.mock.calls
        .map(([statement]) => statement)
        .filter((statement) => /insert into/i.test(statement));
      expect(inserts).toHaveLength(1);
      return inserts[0].split("?").length - 1;
    };

    expect(await countImportBindings(150)).toBe(await countImportBindings(1));
  });

  it("すべて重複で何も登録しなかったときは通知しない", async () => {
    const { member, send, notifications } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints/import", member, {
      endpoints: [{ method: "POST", path: "/login", source: "har" }],
    });
    expect(await readJson(res)).toEqual({ created: 0, skipped: 1 });
    expect("events" in notifications && notifications.events).toEqual([]);
  });

  it("本文が D1 の値の上限を超えると検証前に 413", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints/import", member, {
      endpoints: [{ method: "GET", path: "/x", source: "har", description: "a".repeat(2_000_001) }],
    });
    expect(res.status).toBe(413);
  });

  it("正規化後のパスが上限を超えると 400", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints", member, {
      method: "GET",
      path: ":a/".repeat(700),
    });
    expect(res.status).toBe(400);
  });

  it("上限を超える件数は 400", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/endpoints/import", member, {
      endpoints: Array.from({ length: 1001 }, (_, i) => ({
        method: "GET",
        path: `/${i}`,
        source: "har",
      })),
    });
    expect(res.status).toBe(400);
  });
});

describe("/api/endpoints/:id", () => {
  it("削除済みは一般ユーザーには 404、管理者には返す", async () => {
    const { app, member, admin } = await setup();
    expect((await app.request("/api/endpoints/4", { headers: member })).status).toBe(404);
    const res = await app.request("/api/endpoints/4", { headers: admin });
    expect(await readJson(res)).toMatchObject({
      id: 4,
      domain: { id: 1, name: "対象", deleted: false },
    });
  });

  it("削除済みドメインのエンドポイントは一般ユーザーには 404", async () => {
    const { app, member } = await setup();
    expect((await app.request("/api/endpoints/5", { headers: member })).status).toBe(404);
  });

  it("PUT は version が一致したときだけ更新し、version を進める", async () => {
    const { member, send } = await setup();
    const ok = await send("PUT", "/api/endpoints/2", member, {
      description: "更新",
      version: 1,
    });
    expect(ok.status).toBe(200);
    expect(await readJson(ok)).toMatchObject({
      description: "更新",
      path: "/users/{id}",
      version: 2,
    });

    const stale = await send("PUT", "/api/endpoints/2", member, {
      description: "古い",
      version: 1,
    });
    expect(stale.status).toBe(409);
    expect((await readJson(stale)).code).toBe("version");
  });

  it("PUT は削除済みドメインのエンドポイントを管理者でも更新しない", async () => {
    const { admin, send } = await setup();
    const res = await send("PUT", "/api/endpoints/5", admin, { description: "x", version: 1 });
    expect(res.status).toBe(404);
  });

  it("PUT で他の有効なエンドポイントと同じキーにすると 409", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/endpoints/3", member, { method: "GET", version: 1 });
    expect(res.status).toBe(409);
    expect(await readJson(res)).toEqual({
      error: "同じメソッド・オリジン・パスのエンドポイントが既にあります",
      code: "duplicate",
    });
  });

  it("DELETE は管理者だけが論理削除できる", async () => {
    const { member, admin, send, db } = await setup();
    expect((await send("DELETE", "/api/endpoints/1", member)).status).toBe(403);
    expect((await send("DELETE", "/api/endpoints/1", admin)).status).toBe(200);

    const [row] = await db.select().from(endpoints).where(eq(endpoints.id, 1));
    expect(row).toMatchObject({ deleted: true, version: 2 });
    expect(row.deletedAt).not.toBeNull();
  });

  it("restore は同じキーの有効な行があると 409、無ければ復元する", async () => {
    const { admin, send } = await setup();
    const created = await send("POST", "/api/domains/1/endpoints", admin, {
      method: "GET",
      path: "/old",
    });
    expect(created.status).toBe(201);

    const conflict = await send("PUT", "/api/endpoints/4/restore", admin);
    expect(conflict.status).toBe(409);
    expect((await readJson(conflict)).error).toBe(
      "同じメソッド・オリジン・パスのエンドポイントが既にあります",
    );

    await send("DELETE", `/api/endpoints/${(await readJson(created)).id}`, admin);
    const restored = await send("PUT", "/api/endpoints/4/restore", admin);
    expect(restored.status).toBe(200);
    expect(await readJson(restored)).toMatchObject({ id: 4, deleted: false, deletedAt: null });
  });

  it("restore はドメインの URL と同じオリジンを空にそろえ、空のオリジンの有効な行と重なれば明示のまま復元する", async () => {
    const { admin, send, db } = await setup();
    await db.insert(endpoints).values([
      {
        id: 10,
        domainId: 1,
        origin: "https://example.com",
        method: "PUT",
        path: "/x",
        deleted: true,
        deletedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: 11,
        domainId: 1,
        origin: "https://example.com",
        method: "POST",
        path: "/login",
        deleted: true,
        deletedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    const ok = await send("PUT", "/api/endpoints/10/restore", admin);
    expect(await readJson(ok)).toMatchObject({ id: 10, origin: "", deleted: false });
    const kept = await send("PUT", "/api/endpoints/11/restore", admin);
    expect(kept.status).toBe(200);
    expect(await readJson(kept)).toMatchObject({
      id: 11,
      origin: "https://example.com",
      deleted: false,
    });
  });

  it("restore は管理者のみ", async () => {
    const { member, send } = await setup();
    expect((await send("PUT", "/api/endpoints/4/restore", member)).status).toBe(403);
  });
});
