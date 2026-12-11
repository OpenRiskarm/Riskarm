import { ADMIN_REQUIRED, MAX_BULK_ITEMS } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { domains, endpoints, findingTemplates, flows, perspectives, revisions } from "../db/schema";
import { apiRoutes } from "../routes";
import {
  createMockNotifications,
  createTestApiToken,
  createTestApp,
  getToken,
  readJson,
} from "../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../test/seed";
import { explainQueryPlan } from "../test/test-db";

const deletedAt = "2026-09-02T00:00:00.000Z";

/**
 * どの種類も id 1・2 は削除されていない行、3 は削除済みの行。
 * 遷移フローの 4 は削除済みのドメインの行（単体の削除と同じく対象外）
 */
async function setup() {
  const mockNotifications = createMockNotifications();
  const { app, db, sqlite } = createTestApp({
    routes: apiRoutes,
    notifications: mockNotifications,
  });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domains).values([
    { id: 1, name: "D1" },
    { id: 2, name: "D2" },
    { id: 3, name: "D3", deleted: true, deletedAt },
    { id: 9, name: "削除済み", deleted: true, deletedAt },
  ]);
  await db.insert(endpoints).values([
    { id: 1, domainId: 1, method: "GET", path: "/a" },
    { id: 2, domainId: 1, method: "GET", path: "/b" },
    { id: 3, domainId: 1, method: "GET", path: "/c", deleted: true, deletedAt },
  ]);
  await db.insert(flows).values([
    { id: 1, domainId: 1, name: "F1" },
    { id: 2, domainId: 1, name: "F2" },
    { id: 3, domainId: 1, name: "F3", deleted: true, deletedAt },
    { id: 4, domainId: 9, name: "F4" },
  ]);
  await db.insert(perspectives).values([
    { id: 1, title: "P1" },
    { id: 2, title: "P2" },
    { id: 3, title: "P3", deleted: true, deletedAt },
  ]);
  await db.insert(findingTemplates).values([
    { id: 1, title: "T1" },
    { id: 2, title: "T2" },
    { id: 3, title: "T3", deleted: true, deletedAt },
  ]);
  const tokens = {
    member: await getToken(MEMBER),
    admin: await getToken(ADMIN),
    // 管理者のトークンでも、管理者の権限を付けていなければ管理者の操作はできない
    adminApiToken: await createTestApiToken(db, ADMIN.id),
  };
  const send = async (token: keyof typeof tokens, path: string, body: unknown) => {
    const res = await app.request(path, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens[token]}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await readJson(res) };
  };
  return { db, sqlite, send, mockNotifications };
}

const KINDS = [
  { resource: "domains", table: domains, revision: "domain", event: "domain" },
  { resource: "endpoints", table: endpoints },
  { resource: "flows", table: flows },
  { resource: "perspectives", table: perspectives },
  { resource: "templates", table: findingTemplates, revision: "template", event: "template" },
] as const;

describe.each(KINDS)("POST /api/$resource/bulk/{delete|restore}", (kind) => {
  const deletedFlags = async (db: Awaited<ReturnType<typeof setup>>["db"]) =>
    Object.fromEntries(
      (await db.select({ id: kind.table.id, deleted: kind.table.deleted }).from(kind.table)).map(
        (row) => [row.id, row.deleted],
      ),
    );

  it("管理者以外と、管理者の権限の無い API トークンは 403、件数が範囲外なら 400", async () => {
    const { db, send } = await setup();
    const before = await deletedFlags(db);
    for (const action of ["delete", "restore"]) {
      const path = `/api/${kind.resource}/bulk/${action}`;
      for (const token of ["member", "adminApiToken"] as const) {
        const res = await send(token, path, { ids: [1, 3] });
        expect(res, `${token} ${action}`).toEqual({ status: 403, body: ADMIN_REQUIRED });
      }
      const tooMany = Array.from({ length: MAX_BULK_ITEMS + 1 }, (_, i) => i + 1);
      expect((await send("admin", path, { ids: tooMany })).status).toBe(400);
      expect((await send("admin", path, { ids: [] })).status).toBe(400);
    }
    expect(await deletedFlags(db)).toEqual(before);
  });

  it("削除は削除されていない行だけ、復元は削除済みの行だけを変え、変えた行の id を昇順で返す", async () => {
    const { db, send } = await setup();
    const deleted = await send("admin", `/api/${kind.resource}/bulk/delete`, {
      ids: [2, 1, 3, 999],
    });
    expect(deleted).toEqual({ status: 200, body: { deletedIds: [1, 2] } });
    expect(await deletedFlags(db)).toMatchObject({ 1: true, 2: true, 3: true });

    const restored = await send("admin", `/api/${kind.resource}/bulk/restore`, {
      ids: [3, 1, 999],
    });
    expect(restored).toEqual({ status: 200, body: { restoredIds: [1, 3] } });
    expect(await deletedFlags(db)).toMatchObject({ 1: false, 2: true, 3: false });
  });

  it("行は主キーで引き、deleted の索引で読まない", async () => {
    const { sqlite, send } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");
    await send("admin", `/api/${kind.resource}/bulk/delete`, { ids: [1, 2] });
    const plans = prepare.mock.calls
      .map(([source]) => source)
      .filter((source) => source.startsWith("update"))
      .flatMap((source) => explainQueryPlan(sqlite, source));
    expect(plans.length).toBeGreaterThan(0);
    for (const detail of plans) {
      expect(detail).not.toMatch(
        new RegExp(
          `^SCAN ${kind.resource === "templates" ? "finding_templates" : kind.resource}\\b`,
        ),
      );
      expect(detail).not.toMatch(/USING INDEX .*deleted/);
    }
  });

  if ("revision" in kind) {
    it("削除と復元を更新履歴に残し、1 件以上変えたときだけ通知する", async () => {
      const { db, send, mockNotifications } = await setup();
      await send("admin", `/api/${kind.resource}/bulk/delete`, { ids: [1, 2] });
      await send("admin", `/api/${kind.resource}/bulk/restore`, { ids: [1] });
      // 対象が無いので通知しない
      await send("admin", `/api/${kind.resource}/bulk/restore`, { ids: [999] });

      const rows = await db
        .select({ id: revisions.entityId, version: revisions.version })
        .from(revisions)
        .where(eq(revisions.entityType, kind.revision));
      expect(rows).toEqual(
        expect.arrayContaining([
          { id: 1, version: 1 },
          { id: 2, version: 1 },
          { id: 1, version: 2 },
        ]),
      );
      expect(rows).toHaveLength(3);
      expect(mockNotifications.events).toEqual([
        { kind: `${kind.event}.bulkDeleted`, actor: ADMIN.username, count: 2 },
        { kind: `${kind.event}.bulkRestored`, actor: ADMIN.username, count: 1 },
      ]);
    });
  }
});

describe("遷移フローの一括削除・復元", () => {
  it("単体と同じく、削除済みのドメインの遷移フローは変えない", async () => {
    const { db, send } = await setup();
    expect(await send("admin", "/api/flows/bulk/delete", { ids: [1, 4] })).toMatchObject({
      body: { deletedIds: [1] },
    });
    const [row] = await db.select().from(flows).where(eq(flows.id, 4));
    expect(row.deleted).toBe(false);
  });
});
