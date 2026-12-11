import { ADMIN_REQUIRED, MAX_BULK_FINDINGS } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  authzSplitEndpoints,
  domainRoles,
  domains,
  endpoints,
  findingLocations,
  findings as findingsTable,
} from "../../db/schema";
import {
  asD1Database,
  createMockNotifications,
  createTestApiToken,
  createTestApp,
  getToken,
  readJson,
} from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";
import { createTestDb, explainQueryPlan } from "../../test/test-db";
import { splitEndpointsOfOtherLocations } from "../authz/query";
import { findings } from "./index";

const ALL_IDS = [100, 101, 102, 103, 104];

async function createBulkTestApp() {
  const mockNotifications = createMockNotifications();
  const { app, db, sqlite } = createTestApp({
    routes: { "/api/findings": findings },
    notifications: mockNotifications,
  });
  await seedUsers(db, [
    { id: 1, username: "diagnoser", isAdmin: false },
    { id: 2, username: "reviewer", isAdmin: false },
    { id: 3, username: "other", isAdmin: false },
    { id: 99, username: "admin_user", isAdmin: true },
  ]);
  await db.insert(domains).values([
    { id: 10, name: "Target", createdAt: "2026-09-01T00:00:00.000Z" },
    {
      id: 11,
      name: "Deleted Domain",
      createdAt: "2026-09-01T00:00:00.000Z",
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    },
  ]);
  const finding = (
    id: number,
    values: Partial<typeof findingsTable.$inferInsert> = {},
  ): typeof findingsTable.$inferInsert => ({
    id,
    title: `Finding ${id}`,
    domainId: 10,
    assignedUserId: 1,
    reviewerUserId: null,
    version: 1,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    ...values,
  });
  await db.insert(findingsTable).values([
    finding(100, { reviewerUserId: 2 }),
    finding(101),
    // 担当者が別のユーザー
    finding(102, { assignedUserId: 3 }),
    finding(103, { deleted: true, deletedAt: "2026-09-02T00:00:00.000Z", version: 2 }),
    // 削除済みのドメインの Finding
    finding(104, { domainId: 11 }),
  ]);

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const memberToken = await getToken({ id: 1, username: "diagnoser", isAdmin: false });
  const adminToken = await getToken({ id: 99, username: "admin_user", isAdmin: true });
  const request = (method: string, path: string, token: string, body: unknown) =>
    app.request(`/api/findings/bulk/${path}`, {
      method,
      headers: { ...auth(token), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const versions = async () =>
    Object.fromEntries(
      (
        await db
          .select({ id: findingsTable.id, version: findingsTable.version })
          .from(findingsTable)
      ).map(({ id, version }) => [id, version]),
    );

  return { db, sqlite, mockNotifications, memberToken, adminToken, request, versions };
}

/** 計画のうち、findings と domain_roles を主キー以外（deleted などの索引や走査）で読む段階 */
const primaryKeyViolations = (plan: readonly string[]) =>
  plan.filter(
    (detail) =>
      /^(SEARCH|SCAN) (findings|domain_roles)\b/.test(detail) &&
      !/^SEARCH \w+ USING INTEGER PRIMARY KEY \(rowid=\?\)$/.test(detail),
  );

const tooManyIds = Array.from({ length: MAX_BULK_FINDINGS + 1 }, (_, i) => i + 1);

describe("Finding の一括操作", () => {
  describe("管理者用の操作（削除・復元・担当者）", () => {
    const adminOperations = [
      ["POST", "delete", {}],
      ["POST", "restore", {}],
      ["PUT", "assign", { assignedUserId: 2 }],
    ] as const;

    it.each(adminOperations)(
      "%s %s は管理者以外と API トークン（管理者のものも）を拒む",
      async (method, path, body) => {
        const { db, request, memberToken, versions } = await createBulkTestApp();
        const before = await versions();
        const adminApiToken = await createTestApiToken(db, 99);
        for (const token of [memberToken, adminApiToken]) {
          const res = await request(method, path, token, { findingIds: [100], ...body });
          expect(res.status).toBe(403);
          expect(await readJson(res)).toEqual(ADMIN_REQUIRED);
        }
        expect(await versions()).toEqual(before);
      },
    );

    it.each(adminOperations)(
      `%s %s は ${MAX_BULK_FINDINGS + 1} 件と 0 件を 400 にする`,
      async (method, path, body) => {
        const { request, adminToken } = await createBulkTestApp();
        for (const findingIds of [tooManyIds, []]) {
          const res = await request(method, path, adminToken, { findingIds, ...body });
          expect(res.status).toBe(400);
        }
      },
    );
  });

  describe("POST /api/findings/bulk/delete", () => {
    it("削除されていない Finding だけを削除してバージョンを増やし、まとめて通知する", async () => {
      const { request, adminToken, versions, mockNotifications } = await createBulkTestApp();
      const res = await request("POST", "delete", adminToken, {
        findingIds: [101, 100, 103, 9999],
      });
      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual({ deletedIds: [100, 101] });
      expect(await versions()).toMatchObject({ 100: 2, 101: 2, 102: 1, 103: 2 });
      expect(mockNotifications.events).toEqual([
        { kind: "finding.bulkDeleted", actor: "admin_user", count: 2 },
      ]);
    });

    it("1 件も削除しなければ通知しない", async () => {
      const { request, adminToken, mockNotifications } = await createBulkTestApp();
      const res = await request("POST", "delete", adminToken, { findingIds: [103] });
      expect(await readJson(res)).toEqual({ deletedIds: [] });
      expect(mockNotifications.events).toEqual([]);
    });
  });

  describe("POST /api/findings/bulk/restore", () => {
    it("削除済みの Finding だけを復元し、他の利用者のデータの紐づけがあればエンドポイントを分割し直す", async () => {
      const { db, request, adminToken, versions, mockNotifications } = await createBulkTestApp();
      await db.insert(endpoints).values({ id: 1, domainId: 10, method: "GET", path: "/a" });
      await db.insert(domainRoles).values({ id: 1, domainId: 10, name: "一般" });
      await db
        .insert(findingLocations)
        .values({ findingId: 103, endpointId: 1, roleId: 1, target: "OTHER" });

      const res = await request("POST", "restore", adminToken, { findingIds: [100, 103] });
      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual({ restoredIds: [103] });
      expect(await versions()).toMatchObject({ 100: 1, 103: 3 });
      expect(await db.select().from(authzSplitEndpoints)).toEqual([{ endpointId: 1 }]);
      expect(mockNotifications.events).toEqual([
        { kind: "finding.bulkRestored", actor: "admin_user", count: 1 },
      ]);
    });
  });

  describe("PUT /api/findings/bulk/assign", () => {
    it("値が変わる、削除されていないドメインの削除されていない Finding だけを変え、変更前の担当者を返す", async () => {
      const { request, adminToken, versions, mockNotifications } = await createBulkTestApp();
      const res = await request("PUT", "assign", adminToken, {
        findingIds: ALL_IDS,
        assignedUserId: 3,
      });
      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual({
        changes: [
          { id: 100, previous: 1 },
          { id: 101, previous: 1 },
        ],
      });
      expect(await versions()).toEqual({ 100: 2, 101: 2, 102: 1, 103: 2, 104: 1 });
      expect(mockNotifications.events).toEqual([
        { kind: "finding.bulkAssigneeChanged", actor: "admin_user", count: 2, assignee: "other" },
      ]);
    });

    it("null で担当者を外す", async () => {
      const { request, adminToken } = await createBulkTestApp();
      const res = await request("PUT", "assign", adminToken, {
        findingIds: [100, 102],
        assignedUserId: null,
      });
      expect(await readJson(res)).toEqual({
        changes: [
          { id: 100, previous: 1 },
          { id: 102, previous: 3 },
        ],
      });
    });

    it("存在しないユーザーは 404 にして何も変えない", async () => {
      const { request, adminToken, versions } = await createBulkTestApp();
      const before = await versions();
      const res = await request("PUT", "assign", adminToken, {
        findingIds: [100],
        assignedUserId: 404,
      });
      expect(res.status).toBe(404);
      expect(await versions()).toEqual(before);
    });
  });

  describe("PUT /api/findings/bulk/assign-reviewer", () => {
    it("管理者以外は自分が担当者の行だけを変える", async () => {
      const { request, memberToken, versions, mockNotifications } = await createBulkTestApp();
      const res = await request("PUT", "assign-reviewer", memberToken, {
        findingIds: ALL_IDS,
        reviewerUserId: 2,
      });
      expect(res.status).toBe(200);
      // 100 は既にレビュアー、102 は担当者が別、103 は削除済み、104 はドメインが削除済み
      expect(await readJson(res)).toEqual({ changes: [{ id: 101, previous: null }] });
      expect(await versions()).toEqual({ 100: 1, 101: 2, 102: 1, 103: 2, 104: 1 });
      expect(mockNotifications.events).toEqual([
        { kind: "finding.bulkReviewerChanged", actor: "diagnoser", count: 1, reviewer: "reviewer" },
      ]);
    });

    it("管理者以外は自分をレビュアーにできない", async () => {
      const { request, memberToken, versions } = await createBulkTestApp();
      const before = await versions();
      const res = await request("PUT", "assign-reviewer", memberToken, {
        findingIds: [101],
        reviewerUserId: 1,
      });
      expect(res.status).toBe(400);
      expect(await readJson(res)).toEqual({
        error: "担当者自身をレビュアーに設定することはできません",
      });
      expect(await versions()).toEqual(before);
    });

    it("管理者は担当者に関係なく変えられるが、削除済みの Finding とドメインは変えない", async () => {
      const { request, adminToken } = await createBulkTestApp();
      const res = await request("PUT", "assign-reviewer", adminToken, {
        findingIds: ALL_IDS,
        reviewerUserId: 1,
      });
      expect(await readJson(res)).toEqual({
        changes: [
          { id: 100, previous: 2 },
          { id: 101, previous: null },
          { id: 102, previous: null },
        ],
      });
    });

    it(`${MAX_BULK_FINDINGS + 1} 件は 400、存在しないユーザーは 404`, async () => {
      const { request, memberToken } = await createBulkTestApp();
      const tooMany = await request("PUT", "assign-reviewer", memberToken, {
        findingIds: tooManyIds,
        reviewerUserId: 2,
      });
      expect(tooMany.status).toBe(400);
      const missing = await request("PUT", "assign-reviewer", memberToken, {
        findingIds: [101],
        reviewerUserId: 404,
      });
      expect(missing.status).toBe(404);
    });
  });

  // D1 は読んだ行の数で課金される。deleted などの索引を選ぶと、id ごとに索引と表の 2 行を読む
  it.each([
    ["POST", "delete", {}],
    ["POST", "restore", {}],
    ["PUT", "assign", { assignedUserId: 2 }],
    ["PUT", "assign-reviewer", { reviewerUserId: 2 }],
  ] as const)("%s %s は Finding とロールを主キーで引く", async (method, path, body) => {
    const { sqlite, request, adminToken, memberToken } = await createBulkTestApp();
    const prepare = vi.spyOn(sqlite, "prepare");
    // レビュアーは管理者以外の条件（担当者が自分）も確かめる
    const token = path === "assign-reviewer" ? memberToken : adminToken;
    const res = await request(method, path, token, { findingIds: [100, 101], ...body });
    expect(res.status).toBe(200);
    const statements = prepare.mock.calls
      .map(([statement]) => statement)
      .filter((statement) => /\bfindings\b/.test(statement));
    prepare.mockRestore();
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      const plan = explainQueryPlan(sqlite, statement);
      const findingsSteps = plan.filter((detail) => /^(SEARCH|SCAN) findings\b/.test(detail));
      expect(findingsSteps, statement).not.toEqual([]);
      expect(primaryKeyViolations(plan), statement).toEqual([]);
    }
    // 復元は紐づけが戻った発生箇所のエンドポイントを分割し直す（ロールも引く）
    if (path === "restore") {
      expect(statements.some((statement) => /\bdomain_roles\b/.test(statement))).toBe(true);
    }
  });

  // 単体の復元・作成・更新とロールの復元も、発生箇所をこれらの条件で渡す
  it.each([
    ["Finding の id の配列", { findingIds: [100, 101] }],
    ["finding_id", sql`finding_locations.finding_id = ${100}`],
    ["role_id", sql`finding_locations.role_id = ${1}`],
  ] as const)(
    "発生箇所のエンドポイントの分割（%s）は Finding とロールを主キーで引く",
    (_, locations) => {
      const { db, sqlite } = createTestDb();
      const { sql: statement } = splitEndpointsOfOtherLocations(
        asD1Database(db),
        locations,
      ).toSQL();
      const plan = explainQueryPlan(sqlite, statement);
      expect(
        plan.filter((detail) => /\bdomain_roles\b/.test(detail)),
        statement,
      ).not.toEqual([]);
      expect(primaryKeyViolations(plan), statement).toEqual([]);
    },
  );

  it("一括のルートは /:id のルートと衝突しない", async () => {
    const { request, adminToken } = await createBulkTestApp();
    // /:id/restore（PUT）や /:id/assign として id="bulk" の検証エラーにならない
    const restore = await request("POST", "restore", adminToken, { findingIds: [103] });
    expect(restore.status).toBe(200);
    const assign = await request("PUT", "assign", adminToken, {
      findingIds: [101],
      assignedUserId: 2,
    });
    expect(assign.status).toBe(200);
    const reviewer = await request("PUT", "assign-reviewer", adminToken, {
      findingIds: [101],
      reviewerUserId: 2,
    });
    expect(reviewer.status).toBe(200);
  });
});
