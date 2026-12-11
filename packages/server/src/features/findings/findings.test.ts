import {
  FINDING_FLOW_NOT_FOUND,
  FINDING_FLOWS_MAX,
  FINDING_FLOWS_TOO_MANY,
  FINDING_TEST_ITEM_NOT_FOUND,
  findingListResponseSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  authzSplitEndpoints,
  domainRoles,
  domains,
  endpoints,
  findingFlows,
  findingLocations,
  findings as findingsTable,
  findingTestItems,
  flows,
  perspectives,
  testItems,
} from "../../db/schema";
import {
  asD1Database,
  createMockNotifications,
  createTestApp,
  getToken,
  readJson,
} from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";
import { domains as domainsRouter } from "../domains";
import { findings } from "./index";
import { insertFindingTestItems } from "./test-item-links";

async function createFindingsTestApp() {
  const mockNotifications = createMockNotifications();
  const { app, db, sqlite } = createTestApp({
    routes: {
      "/api/findings": findings,
      "/api/domains": domainsRouter,
    },
    notifications: mockNotifications,
  });
  await seedUsers(db, [
    {
      id: 1,
      username: "member1",
      isAdmin: false,
    },
    {
      id: 2,
      username: "member2",
      isAdmin: false,
    },
    {
      id: 3,
      username: "admin",
      isAdmin: true,
    },
  ]);

  await db.insert(domains).values([
    {
      id: 10,
      name: "Active Domain",
      startDate: "2026-09-01T00:00:00.000Z",
      endDate: "2026-09-10T00:00:00.000Z",
      createdAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
    },
    {
      id: 20,
      name: "Deleted Domain",
      startDate: "2026-09-01T00:00:00.000Z",
      endDate: "2026-09-10T00:00:00.000Z",
      createdAt: "2026-09-01T00:00:00.000Z",
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    },
  ]);

  await db.insert(findingsTable).values([
    {
      id: 100,
      title: "Active Finding in Active Domain",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "NOT_STARTED",
      severity: "重大",
      feasibility: "高",
      riskLevel: "緊急",
      version: 1,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
    },
    {
      id: 200,
      title: "Finding in Deleted Domain",
      domainId: 20,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "NOT_STARTED",
      severity: "中",
      feasibility: "中",
      riskLevel: "中",
      version: 1,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
    },
    {
      id: 300,
      title: "Deleted Finding",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "NOT_STARTED",
      severity: "低",
      feasibility: "低",
      riskLevel: "低",
      version: 1,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    },
  ]);

  const member1Token = await getToken({ id: 1, username: "member1", isAdmin: false });

  const member2Token = await getToken({ id: 2, username: "member2", isAdmin: false });

  const adminToken = await getToken({ id: 3, username: "admin", isAdmin: true });

  return { app, member1Token, member2Token, adminToken, db, sqlite, mockNotifications };
}

describe("Findings API", () => {
  describe("POST /api/domains/:domainId/findings", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createFindingsTestApp();
      const res = await app.request("/api/domains/10/findings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New Finding" }),
      });
      expect(res.status).toBe(401);
    });

    it("creates a finding via /api/domains/:domainId/findings, calculates riskLevel, sets version=1, and sends Discord notification", async () => {
      const { app, member1Token, mockNotifications } = await createFindingsTestApp();
      const res = await app.request("/api/domains/10/findings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "SQL Injection @everyone [test]",
          severity: "高",
          feasibility: "高",
          description: "Search parameter is vulnerable",
        }),
      });

      expect(res.status).toBe(201);
      const data = await readJson(res);
      expect(data.id).toBeDefined();
      expect(data.title).toBe("SQL Injection @everyone [test]");
      expect(data.domainId).toBe(10);
      expect(data.assignedUserId).toBe(1);
      expect(data.status).toBe("NOT_STARTED");
      expect(data.riskLevel).toBe("緊急");
      expect(data.version).toBe(1);

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "finding.created",
          actor: "member1",
          finding: { id: data.id, title: "SQL Injection @everyone [test]" },
        }),
      );
    });

    it("クライアント指定の status は無視して必ず NOT_STARTED で作成する", async () => {
      // クライアント指定の status を使うと、レビュー完了済みの Finding を一般ユーザーが直接作れてしまう
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/domains/10/findings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "Forged", status: "REVIEWED" }),
      });

      expect(res.status).toBe(201);
      expect((await readJson(res)).status).toBe("NOT_STARTED");
    });

    it("returns 400 on validation error", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/domains/10/findings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "",
        }),
      });

      expect(res.status).toBe(400);
    });

    it("returns 404 when target domain does not exist or is deleted", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/domains/20/findings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "Finding in Deleted Domain" }),
      });

      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/domains/:domainId/findings", () => {
    // 全体の一覧とは規則が異なる
    it("ドメインが存在しなければ 404", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/domains/999/findings", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });
      expect(res.status).toBe(404);
    });

    it("削除済みドメインは非管理者に 404（空配列ではない）", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/domains/20/findings", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });
      expect(res.status).toBe(404);
    });

    it("削除済みドメインでも管理者には配下の Finding を返す", async () => {
      const { app, adminToken } = await createFindingsTestApp();
      const res = await app.request("/api/domains/20/findings", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.status).toBe(200);
      const data = findingListResponseSchema.parse(await readJson(res));
      expect(data.items.map((f) => f.domainId)).toEqual([20]);
    });

    it("削除済み Finding は含めない", async () => {
      const { app, adminToken } = await createFindingsTestApp();
      const res = await app.request("/api/domains/10/findings", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.status).toBe(200);
      const data = findingListResponseSchema.parse(await readJson(res));
      expect(data.items.map((f) => f.id)).toEqual([100]);
    });
  });

  describe("GET /api/domains/:domainId/findings/options", () => {
    it("ドメインの削除されていない Finding の id・タイトル・未検出かを返す", async () => {
      const { app, db, member1Token } = await createFindingsTestApp();
      await db
        .insert(findingsTable)
        .values({ id: 101, domainId: 10, title: "未検出", notFound: true, assignedUserId: 1 });
      const res = await app.request("/api/domains/10/findings/options", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });

      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual([
        { id: 100, title: "Active Finding in Active Domain", notFound: false },
        { id: 101, title: "未検出", notFound: true },
      ]);
    });

    it("削除済みドメインは非管理者に 404", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/domains/20/findings/options", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/findings", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createFindingsTestApp();
      const res = await app.request("/api/findings");
      expect(res.status).toBe(401);
    });

    it("一般ユーザーには削除済みと削除済みドメインの Finding を返さない（本文は含めない）", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/findings", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });

      expect(res.status).toBe(200);
      const data = findingListResponseSchema.parse(await readJson(res));
      expect(data.total).toBe(1);
      expect(data.items[0]).toMatchObject({
        id: 100,
        domain: { id: 10, name: "Active Domain", deleted: false },
        assignedUser: { username: "member1" },
        reviewerUser: { username: "member2" },
      });
      const raw = (await readJson(
        await app.request("/api/findings", {
          headers: { Authorization: `Bearer ${member1Token}` },
        }),
      )) as { items: object[] };
      expect(raw.items[0]).not.toHaveProperty("description");
      expect(raw.items[0]).not.toHaveProperty("locations");
    });

    it("deleted=only は管理者だけが Finding 自体の削除済みを取得できる", async () => {
      const { app, member1Token, adminToken } = await createFindingsTestApp();
      const member = await app.request("/api/findings?deleted=only", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });
      expect(member.status).toBe(403);

      const res = await app.request("/api/findings?deleted=only", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = findingListResponseSchema.parse(await readJson(res));
      expect(data.items.map((f) => f.id)).toEqual([300]);
    });

    it("domainId と q を条件にする", async () => {
      const { app, adminToken } = await createFindingsTestApp();
      const list = async (query: string) =>
        findingListResponseSchema
          .parse(
            await readJson(
              await app.request(`/api/findings?${query}`, {
                headers: { Authorization: `Bearer ${adminToken}` },
              }),
            ),
          )
          .items.map((f) => f.id);

      expect(await list("domainId=10")).toEqual([100]);
      expect(await list("domainId=20")).toEqual([]);
      // 削除済みの一覧では選択肢に無い削除済みのドメインもあるので、ドメイン名の文字を条件にする
      expect(await list("deleted=only&domain=active")).toEqual([300]);
      expect(await list("deleted=only&domain=deleted")).toEqual([]);
      expect(await list("q=active%20finding")).toEqual([100]);
      expect(await list("q=nothing")).toEqual([]);
    });

    it("列挙は定義順で、未設定の担当者と未検出は末尾に並べる", async () => {
      const { app, adminToken, db } = await createFindingsTestApp();
      await db.insert(findingsTable).values([
        { id: 101, title: "b", domainId: 10, severity: "低", riskLevel: "低", status: "WIP" },
        { id: 102, title: "c", domainId: 10, notFound: true, status: "REVIEWED" },
        { id: 103, title: "d", domainId: 10, severity: "中", riskLevel: "中", assignedUserId: 2 },
      ]);
      const list = async (query: string) =>
        findingListResponseSchema
          .parse(
            await readJson(
              await app.request(`/api/findings?${query}`, {
                headers: { Authorization: `Bearer ${adminToken}` },
              }),
            ),
          )
          .items.map((f) => f.id);

      expect(await list("sort=riskLevel")).toEqual([100, 103, 101, 102]);
      expect(await list("sort=riskLevel&order=desc")).toEqual([102, 101, 103, 100]);
      expect(await list("sort=severity")).toEqual([100, 103, 101, 102]);
      expect(await list("sort=status&order=desc")).toEqual([102, 101, 103, 100]);
      expect(await list("sort=assignee&order=desc")).toEqual([103, 100, 102, 101]);
      expect(await list("sort=id&order=desc&pageSize=25&page=1")).toEqual([103, 102, 101, 100]);

      // 表の列ごとの検索。未検出は危険度の「未検出」でだけ選ぶ
      expect(await list("title=active")).toEqual([100]);
      expect(await list(`riskLevel=${encodeURIComponent("中")}`)).toEqual([103]);
      expect(await list(`riskLevel=${encodeURIComponent("未検出")}`)).toEqual([102]);
      expect(await list(`severity=${encodeURIComponent("低")}`)).toEqual([101]);
      expect(await list("status=WIP")).toEqual([101]);
      expect(await list("assignee=member2&reviewer=")).toEqual([103]);
      expect(await list("reviewer=MEMBER2")).toEqual([100]);
      // 候補から選んだ人は id で完全一致にする。部分一致の「member」は member1 と member2 の両方に一致する
      expect(await list("assignee=member")).toEqual([100, 103]);
      expect(await list("assigneeId=2")).toEqual([103]);
      expect(await list("assigneeId=1")).toEqual([100]);
      expect(await list("reviewerId=2")).toEqual([100]);
      expect(await list("reviewerId=1")).toEqual([]);
      // 範囲外のページでは件数を数え直す。担当者の検索もそのクエリで使えること
      const outOfRange = findingListResponseSchema.parse(
        await readJson(
          await app.request("/api/findings?assignee=member2&page=2", {
            headers: { Authorization: `Bearer ${adminToken}` },
          }),
        ),
      );
      expect(outOfRange).toMatchObject({ items: [], total: 1 });
    });
  });

  describe("GET /api/findings/:id", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createFindingsTestApp();
      const res = await app.request("/api/findings/100");
      expect(res.status).toBe(401);
    });

    it("returns finding detail with domain, assignedUser, and reviewerUser info", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/findings/100", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.id).toBe(100);
      expect(data.version).toBe(1);
      expect(data.domain.name).toBe("Active Domain");
      expect(data.assignedUser.username).toBe("member1");
      expect(data.assignedUser).not.toHaveProperty("passwordHash");
      expect(data.reviewerUser.username).toBe("member2");
      expect(data.reviewerUser).not.toHaveProperty("passwordHash");
    });

    it("returns 404 for member when parent domain is deleted", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/findings/200", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });

      expect(res.status).toBe(404);
    });

    it("returns 404 for member when finding itself is deleted", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/findings/300", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });

      expect(res.status).toBe(404);
    });

    it("allows admin to view finding even if parent domain or finding is deleted", async () => {
      const { app, adminToken } = await createFindingsTestApp();
      const res = await app.request("/api/findings/200", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.status).toBe(200);
    });
  });

  describe("PUT /api/findings/:id", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createFindingsTestApp();
      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Updated", version: 1 }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 when non-assigned member attempts to update", async () => {
      const { app, member2Token } = await createFindingsTestApp();
      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${member2Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Unauthorized Edit",
          version: 1,
        }),
      });

      expect(res.status).toBe(403);
    });

    it("updates finding, increments version, recalculates riskLevel, includes user info, and sends Discord notification", async () => {
      const { app, member1Token, mockNotifications } = await createFindingsTestApp();
      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Updated Title @here",
          severity: "中",
          feasibility: "低",
          version: 1,
        }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.title).toBe("Updated Title @here");
      expect(data.version).toBe(2);
      expect(data.riskLevel).toBe("低"); // 中 x 低 = 低
      // キャッシュ破壊防止: assignedUser と reviewerUser がレスポンスに含まれること
      expect(data.assignedUser).toBeDefined();
      expect(data.assignedUser.username).toBe("member1");
      expect(data.reviewerUser).toBeDefined();
      expect(data.reviewerUser.username).toBe("member2");

      // 通知はイベントとして送出される（文面の組み立てはアダプタの責務）
      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "finding.updated",
          actor: "member1",
          finding: { id: data.id, title: "Updated Title @here" },
        }),
      );
    });

    it("省略したフィールドは現在値を保つ（部分更新）", async () => {
      // 全フィールドに .default() を置くと、title だけの更新で他が全消去される
      const { app, member1Token } = await createFindingsTestApp();
      const before = await readJson(
        await app.request("/api/findings/100", {
          headers: { Authorization: `Bearer ${member1Token}` },
        }),
      );

      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "タイトルだけ変更", version: before.version }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.title).toBe("タイトルだけ変更");
      expect(data.severity).toBe(before.severity);
      expect(data.feasibility).toBe(before.feasibility);
      expect(data.riskLevel).toBe(before.riskLevel);
      expect(data.description).toBe(before.description);
      expect(data.locations).toEqual(before.locations);
      expect(data.reproductionSteps).toEqual(before.reproductionSteps);
    });

    it("version だけを送る更新は内容を変えない", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const headers = { Authorization: `Bearer ${member1Token}` };
      const before = await readJson(await app.request("/api/findings/100", { headers }));

      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ version: before.version }),
      });

      expect(res.status).toBe(200);
      const { version: _v, updatedAt: _u, ...after } = await readJson(res);
      const { version: _bv, updatedAt: _bu, ...unchanged } = before;
      expect(after).toEqual(unchanged);
    });

    it("returns 400 when PUT payload is invalid", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "",
          version: -1,
        }),
      });

      expect(res.status).toBe(400);
    });

    it("returns 404 when non-admin attempts to update a finding in a deleted domain or deleted finding", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      const res = await app.request("/api/findings/200", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Try to edit in deleted domain",
          version: 1,
        }),
      });

      expect(res.status).toBe(404);
    });

    it("allows admin to update finding even if not assigned", async () => {
      const { app, adminToken } = await createFindingsTestApp();
      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Admin Edit",
          version: 1,
        }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.title).toBe("Admin Edit");
      expect(data.version).toBe(2);
    });

    it("allows admin to update a finding in a deleted domain", async () => {
      const { app, adminToken } = await createFindingsTestApp();
      const res = await app.request("/api/findings/200", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Admin Edit In Deleted Domain",
          version: 1,
        }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.title).toBe("Admin Edit In Deleted Domain");
      expect(data.version).toBe(2);
    });

    it("returns 409 Conflict on optimistic locking conflict", async () => {
      const { app, member1Token, db } = await createFindingsTestApp();

      // 先に別ユーザーが更新して version を 2 に上げる
      await db
        .update(findingsTable)
        .set({ title: "Concurrent Edit", version: 2 })
        .where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${member1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Stale Edit",
          version: 1,
        }),
      });

      expect(res.status).toBe(409);
      const data = await readJson(res);
      expect(data).toEqual(VERSION_CONFLICT);

      const current = await db.select().from(findingsTable).where(eq(findingsTable.id, 100)).get();
      expect(current?.title).toBe("Concurrent Edit");
      expect(current?.version).toBe(2);
    });
  });

  describe("testItemIds（紐づける診断項目）", () => {
    async function withTestItems() {
      const context = await createFindingsTestApp();
      await context.db.insert(perspectives).values([
        { id: 7, title: "SQLi" },
        { id: 8, title: "XSS" },
      ]);
      await context.db.insert(endpoints).values([
        { id: 1, domainId: 10, method: "GET", path: "/search" },
        { id: 2, domainId: 10, method: "POST", path: "/login" },
        { id: 3, domainId: 20, method: "GET", path: "/other" },
      ]);
      await context.db.insert(domainRoles).values({ id: 5, domainId: 10, name: "一般" });
      // 11: SQLi×/search, 12: XSS×/search, 13: SQLi×/login, 14: 別のドメイン, 15: 削除済み
      await context.db.insert(testItems).values([
        { id: 11, domainId: 10, endpointId: 1, perspectiveId: 7 },
        { id: 12, domainId: 10, endpointId: 1, perspectiveId: 8 },
        { id: 13, domainId: 10, endpointId: 2, perspectiveId: 7 },
        { id: 14, domainId: 20, endpointId: 3, perspectiveId: 7 },
        { id: 15, domainId: 10, endpointId: 2, perspectiveId: 8, deleted: true },
      ]);
      const send = (method: string, path: string, body: unknown) =>
        context.app.request(path, {
          method,
          headers: {
            Authorization: `Bearer ${context.member1Token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
      const linkedIds = async (findingId: number) =>
        (
          await context.db
            .select({ id: findingTestItems.testItemId })
            .from(findingTestItems)
            .where(eq(findingTestItems.findingId, findingId))
        )
          .map((row) => row.id)
          .sort();
      return { ...context, send, linkedIds };
    }

    it("複数の診断観点の診断項目を紐づけ、発生箇所を省略するとエンドポイントのロールの無い発生箇所を加える", async () => {
      const { send } = await withTestItems();
      const res = await send("POST", "/api/domains/10/findings", {
        title: "a",
        testItemIds: [13, 11, 12],
      });
      expect(res.status).toBe(201);
      const created = await readJson(res);
      // 診断観点の表示順、エンドポイントの順
      expect(created.testItems).toEqual([
        expect.objectContaining({ id: 13, path: "/login" }),
        {
          id: 11,
          target: "ENDPOINT",
          endpointId: 1,
          method: "GET",
          path: "/search",
          perspective: { id: 7, title: "SQLi" },
          deleted: false,
        },
        expect.objectContaining({ id: 12, perspective: { id: 8, title: "XSS" } }),
      ]);
      expect(
        created.locations.map((l: { endpointId: number; role: unknown }) => [l.endpointId, l.role]),
      ).toEqual([
        [2, null],
        [1, null],
      ]);
      expect(
        (await readJson(await send("GET", `/api/findings/${created.id}`, undefined))).testItems,
      ).toEqual(created.testItems);
    });

    it("発生箇所を指定すると、診断項目のエンドポイントを加えずにそのまま保存する", async () => {
      const { send } = await withTestItems();
      const locations = [{ endpointId: 1, roleId: 5 }];
      const created = await readJson(
        await send("POST", "/api/domains/10/findings", {
          title: "a",
          locations,
          testItemIds: [13],
        }),
      );
      expect(created.locations).toEqual([expect.objectContaining({ endpointId: 1 })]);
      const updated = await readJson(
        await send("PUT", `/api/findings/${created.id}`, {
          locations,
          testItemIds: [13, 11],
          version: 1,
        }),
      );
      expect(updated.locations).toEqual([expect.objectContaining({ endpointId: 1 })]);
    });

    it("認可のセルの発生箇所は診断項目を紐づけない", async () => {
      const { send, linkedIds } = await withTestItems();
      const created = await readJson(
        await send("POST", "/api/domains/10/findings", {
          title: "a",
          locations: [{ endpointId: 1, roleId: 5 }],
        }),
      );
      expect(created.testItems).toEqual([]);
      expect(await linkedIds(created.id)).toEqual([]);
    });

    it("更新で指定すると置き換え、省略すると保つ。発生箇所を省略しても今の発生箇所にエンドポイントを加える", async () => {
      const { send, linkedIds } = await withTestItems();
      // 先にセル、後で診断項目の順でも、診断項目と発生箇所が付く
      await send("PUT", "/api/findings/100", {
        locations: [{ endpointId: 1, roleId: 5 }],
        version: 1,
      });
      const linked = await readJson(
        await send("PUT", "/api/findings/100", { testItemIds: [11], version: 2 }),
      );
      expect(linked.testItems.map((t: { id: number }) => t.id)).toEqual([11]);
      expect(
        linked.locations.map((l: { endpointId: number; role: unknown }) => [l.endpointId, l.role]),
      ).toEqual([
        [1, { id: 5, name: "一般", target: "OWN" }],
        [1, null],
      ]);

      const kept = await readJson(
        await send("PUT", "/api/findings/100", { title: "x", version: 3 }),
      );
      expect(kept.testItems.map((t: { id: number }) => t.id)).toEqual([11]);

      const replaced = await readJson(
        await send("PUT", "/api/findings/100", { testItemIds: [12], version: 4 }),
      );
      expect(replaced.testItems.map((t: { id: number }) => t.id)).toEqual([12]);
      // 外した診断項目の発生箇所はサーバーでは外さない
      expect(replaced.locations).toHaveLength(2);
      expect(await linkedIds(100)).toEqual([12]);
    });

    it("発生箇所を加えるのは新しく紐づけた診断項目だけで、紐づけ済みの項目の発生箇所を外した保存では戻さない", async () => {
      const { send, db } = await withTestItems();
      await send("PUT", "/api/findings/100", { testItemIds: [11], version: 1 });
      const removed = await readJson(
        await send("PUT", "/api/findings/100", { testItemIds: [11], locations: [], version: 2 }),
      );
      expect(removed.locations).toEqual([]);

      // 紐づけ済みの項目のエンドポイントが削除されても、ほかの欄だけの保存はできる
      await db.update(endpoints).set({ deleted: true }).where(eq(endpoints.id, 1));
      const saved = await send("PUT", "/api/findings/100", {
        title: "x",
        testItemIds: [11],
        locations: [],
        version: 3,
      });
      expect(saved.status).toBe(200);
    });

    it("version が古い更新は 409 で、紐づけも変えない", async () => {
      const { send, linkedIds } = await withTestItems();
      await send("PUT", "/api/findings/100", { testItemIds: [11], version: 1 });
      const stale = await send("PUT", "/api/findings/100", { testItemIds: [12], version: 1 });
      expect(stale.status).toBe(409);
      expect(await linkedIds(100)).toEqual([11]);
    });

    it("ほかのドメイン・存在しない・削除済みの診断項目と重複は 400 で、紐づけ済みなら削除後も保てる", async () => {
      const { send, db, linkedIds } = await withTestItems();
      for (const testItemIds of [[14], [999], [15], [11, 11]]) {
        const created = await send("POST", "/api/domains/10/findings", { title: "a", testItemIds });
        expect(created.status, `作成 ${testItemIds}`).toBe(400);
        const updated = await send("PUT", "/api/findings/100", { testItemIds, version: 1 });
        expect(updated.status, `更新 ${testItemIds}`).toBe(400);
      }
      // 外せるよう、紐づけられない項目を返す
      const rejected = await send("POST", "/api/domains/10/findings", {
        title: "a",
        testItemIds: [11, 15, 999],
      });
      expect(await readJson(rejected)).toEqual({
        error: FINDING_TEST_ITEM_NOT_FOUND,
        testItemIds: [15, 999],
      });

      await db.insert(findingTestItems).values({ findingId: 100, testItemId: 15 });
      const kept = await send("PUT", "/api/findings/100", { testItemIds: [15, 11], version: 1 });
      expect(kept.status).toBe(200);
      expect((await readJson(kept)).testItems).toContainEqual(
        expect.objectContaining({ id: 15, deleted: true }),
      );
      expect(await linkedIds(100)).toEqual([11, 15]);
    });

    it("確かめた後に削除された診断項目は新しく紐づけると制約違反になり、紐づけ済みの削除済みの項目は残す", async () => {
      const { db, linkedIds } = await withTestItems();
      await db.update(testItems).set({ deleted: true }).where(eq(testItems.id, 13));
      await expect(
        insertFindingTestItems(asD1Database(db), 100, [11, 13, 15], { alreadyLinkedIds: [15] }),
      ).rejects.toThrow();
      await insertFindingTestItems(asD1Database(db), 100, [11, 15], { alreadyLinkedIds: [15] });
      expect(await linkedIds(100)).toEqual([11, 15]);
    });

    it("確かめた後、保存の前に診断項目が削除されると 400 で、その ID を返す", async () => {
      const { send, sqlite, db } = await withTestItems();
      await db.insert(findingTestItems).values({ findingId: 100, testItemId: 12 });
      // 確かめた後、紐づけを入れる前の文の実行時に 13 を削除する
      sqlite.exec(`
        CREATE TRIGGER delete_13_on_create AFTER INSERT ON findings
        BEGIN UPDATE test_items SET deleted = 1 WHERE id = 13; END;
        CREATE TRIGGER delete_13_on_update AFTER DELETE ON finding_test_items
        BEGIN UPDATE test_items SET deleted = 1 WHERE id = 13; END;
      `);
      const expected = { error: FINDING_TEST_ITEM_NOT_FOUND, testItemIds: [13] };
      const created = await send("POST", "/api/domains/10/findings", {
        title: "a",
        testItemIds: [11, 13],
      });
      expect(created.status).toBe(400);
      expect(await readJson(created)).toEqual(expected);

      sqlite.exec("UPDATE test_items SET deleted = 0 WHERE id = 13");
      const updated = await send("PUT", "/api/findings/100", {
        locations: [],
        testItemIds: [11, 13],
        version: 1,
      });
      expect(updated.status).toBe(400);
      expect(await readJson(updated)).toEqual(expected);
    });
  });

  describe("flowIds（紐づける遷移フロー）", () => {
    async function withFlows() {
      const context = await createFindingsTestApp();
      await context.db.insert(perspectives).values({ id: 9, title: "手順飛ばし", target: "FLOW" });
      await context.db.insert(flows).values([
        { id: 1, domainId: 10, name: "購入" },
        { id: 2, domainId: 10, name: "パスワード再設定" },
        { id: 3, domainId: 20, name: "別のドメイン" },
        { id: 4, domainId: 10, name: "削除済み", deleted: true },
      ]);
      // 21: 手順飛ばし×購入, 22: 削除済みのフロー
      await context.db.insert(testItems).values([
        { id: 21, domainId: 10, flowId: 1, perspectiveId: 9 },
        { id: 22, domainId: 10, flowId: 4, perspectiveId: 9 },
      ]);
      const send = (method: string, path: string, body?: unknown) =>
        context.app.request(path, {
          method,
          headers: {
            Authorization: `Bearer ${context.member1Token}`,
            "Content-Type": "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      const flowIdsOf = (finding: { flows: { id: number }[] }) => finding.flows.map((f) => f.id);
      return { ...context, send, flowIdsOf };
    }

    it("紐づけた順に返し、更新で指定すると置き換え、省略すると保つ", async () => {
      const { send, flowIdsOf } = await withFlows();
      const created = await readJson(
        await send("POST", "/api/domains/10/findings", { title: "a", flowIds: [2, 1] }),
      );
      expect(created.flows).toEqual([
        { id: 2, name: "パスワード再設定", deleted: false },
        { id: 1, name: "購入", deleted: false },
      ]);
      expect((await readJson(await send("GET", `/api/findings/${created.id}`))).flows).toEqual(
        created.flows,
      );

      const replaced = await readJson(
        await send("PUT", `/api/findings/${created.id}`, { flowIds: [1], version: 1 }),
      );
      expect(flowIdsOf(replaced)).toEqual([1]);
      const kept = await readJson(
        await send("PUT", `/api/findings/${created.id}`, { title: "x", version: 2 }),
      );
      expect(flowIdsOf(kept)).toEqual([1]);
    });

    it("version が古い更新は 409 で、紐づけも変えない", async () => {
      const { send, flowIdsOf } = await withFlows();
      await send("PUT", "/api/findings/100", { flowIds: [1], version: 1 });
      const stale = await send("PUT", "/api/findings/100", { flowIds: [2], version: 1 });
      expect(stale.status).toBe(409);
      expect(flowIdsOf(await readJson(await send("GET", "/api/findings/100")))).toEqual([1]);
    });

    it("ほかのドメイン・存在しない・削除済みの遷移フローと重複は 400 で、紐づけ済みなら削除後も保てる", async () => {
      const { send, db } = await withFlows();
      for (const flowIds of [[3], [999], [4], [1, 1]]) {
        const created = await send("POST", "/api/domains/10/findings", { title: "a", flowIds });
        expect(created.status, `作成 ${flowIds}`).toBe(400);
        const updated = await send("PUT", "/api/findings/100", { flowIds, version: 1 });
        expect(updated.status, `更新 ${flowIds}`).toBe(400);
      }
      const missing = await send("PUT", "/api/findings/100", { flowIds: [1, 4, 3], version: 1 });
      expect(await readJson(missing)).toEqual({ error: FINDING_FLOW_NOT_FOUND, flowIds: [4, 3] });

      await db.insert(findingFlows).values({ findingId: 100, flowId: 4 });
      const kept = await send("PUT", "/api/findings/100", { flowIds: [4, 1], version: 1 });
      expect(kept.status).toBe(200);
      expect((await readJson(kept)).flows).toEqual([
        { id: 4, name: "削除済み", deleted: true },
        { id: 1, name: "購入", deleted: false },
      ]);
    });

    it("遷移フローの診断項目を紐づけ、flowIds を省略するとその遷移フローを加える", async () => {
      const { send, flowIdsOf } = await withFlows();
      const created = await readJson(
        await send("POST", "/api/domains/10/findings", { title: "a", testItemIds: [21] }),
      );
      expect(created.testItems).toEqual([
        {
          id: 21,
          target: "FLOW",
          flowId: 1,
          flowName: "購入",
          perspective: { id: 9, title: "手順飛ばし" },
          deleted: false,
        },
      ]);
      expect(flowIdsOf(created)).toEqual([1]);
      expect(created.locations).toEqual([]);

      await send("PUT", "/api/findings/100", { flowIds: [2], version: 1 });
      const added = await readJson(
        await send("PUT", "/api/findings/100", { testItemIds: [21], version: 2 }),
      );
      expect(flowIdsOf(added)).toEqual([2, 1]);

      // 指定した flowIds はそのまま保存する
      const asSent = await readJson(
        await send("PUT", "/api/findings/100", { testItemIds: [], flowIds: [], version: 3 }),
      );
      expect(flowIdsOf(asSent)).toEqual([]);
      const relinked = await readJson(
        await send("PUT", "/api/findings/100", { testItemIds: [21], flowIds: [2], version: 4 }),
      );
      expect(flowIdsOf(relinked)).toEqual([2]);
    });

    it("flowIds を省略した更新で、加えた遷移フローが上限を超えると 400 を返す", async () => {
      const { send, db } = await withFlows();
      const linkedIds = Array.from({ length: FINDING_FLOWS_MAX }, (_, i) => 101 + i);
      await db
        .insert(flows)
        .values(linkedIds.map((id) => ({ id, domainId: 10, name: `フロー${id}` })));
      await db
        .insert(findingFlows)
        .values(linkedIds.map((flowId, sortOrder) => ({ findingId: 100, flowId, sortOrder })));
      const res = await send("PUT", "/api/findings/100", { testItemIds: [21], version: 1 });
      expect(res.status).toBe(400);
      expect(await readJson(res)).toEqual({ error: FINDING_FLOWS_TOO_MANY });
    });

    it("flowIds を省略した更新で、紐づけ済みの削除された遷移フローは残す", async () => {
      const { send, db, flowIdsOf } = await withFlows();
      await db.insert(findingFlows).values({ findingId: 100, flowId: 4 });
      const res = await send("PUT", "/api/findings/100", { testItemIds: [21], version: 1 });
      expect(res.status).toBe(200);
      expect(flowIdsOf(await readJson(res))).toEqual([4, 1]);
    });

    it("削除された遷移フローの診断項目は紐づけられない", async () => {
      const { send } = await withFlows();
      const res = await send("POST", "/api/domains/10/findings", { title: "a", testItemIds: [22] });
      expect(res.status).toBe(400);
      expect(await readJson(res)).toEqual({
        error: FINDING_TEST_ITEM_NOT_FOUND,
        testItemIds: [22],
      });
    });

    // batch の巻き戻しは test-item-links.d1.test.ts で確かめる
    it("確かめた後、保存の前に遷移フローが削除されると 400 を返す", async () => {
      const { send, sqlite, db } = await withFlows();
      await db.insert(findingFlows).values({ findingId: 100, flowId: 2 });
      sqlite.exec(`
        CREATE TRIGGER delete_flow_on_create AFTER INSERT ON findings
        BEGIN UPDATE flows SET deleted = 1 WHERE id = 1; END;
        CREATE TRIGGER delete_flow_on_update AFTER DELETE ON finding_flows
        BEGIN UPDATE flows SET deleted = 1 WHERE id = 1; END;
      `);
      const created = await send("POST", "/api/domains/10/findings", { title: "a", flowIds: [1] });
      expect(created.status).toBe(400);
      expect(await readJson(created)).toEqual({ error: FINDING_FLOW_NOT_FOUND, flowIds: [1] });

      sqlite.exec("UPDATE flows SET deleted = 0 WHERE id = 1");
      const updated = await send("PUT", "/api/findings/100", { flowIds: [2, 1], version: 1 });
      expect(updated.status).toBe(400);
      expect(await readJson(updated)).toEqual({ error: FINDING_FLOW_NOT_FOUND, flowIds: [1] });
    });
  });

  describe("参考文献", () => {
    it("旧形式（URL 文字列）で保存された参考文献を構造化して返し、部分更新でも構造化して保存する", async () => {
      const { app, member1Token, sqlite } = await createFindingsTestApp();
      sqlite
        .prepare('UPDATE findings SET "references" = ? WHERE id = 100')
        .run(JSON.stringify(["https://owasp.org/Top10/"]));
      const expected = [{ title: "https://owasp.org/Top10/", url: "https://owasp.org/Top10/" }];

      const res = await app.request("/api/findings/100", {
        headers: { Authorization: `Bearer ${member1Token}` },
      });
      expect((await readJson(res)).references).toEqual(expected);

      await app.request("/api/findings/100", {
        method: "PUT",
        headers: { Authorization: `Bearer ${member1Token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "タイトルだけ変更", version: 1 }),
      });
      const stored = sqlite
        .prepare('SELECT "references" AS refs FROM findings WHERE id = 100')
        .get() as {
        refs: string;
      };
      expect(JSON.parse(stored.refs)).toEqual(expected);
    });

    it("保存値を読めないときは列と値の先頭を付けて例外にする", async () => {
      const { db, sqlite } = await createFindingsTestApp();
      sqlite.prepare('UPDATE findings SET "references" = ? WHERE id = 100').run("not json");

      await expect(
        db.select().from(findingsTable).where(eq(findingsTable.id, 100)),
      ).rejects.toThrow(/findings\.references.*not json/);
    });

    it("http(s) 以外の URL やタイトルの無い参考文献は 400", async () => {
      const { app, member1Token } = await createFindingsTestApp();
      for (const reference of [
        { title: "x", url: "javascript:alert(1)" },
        { title: " ", url: "https://owasp.org/" },
      ]) {
        const res = await app.request("/api/domains/10/findings", {
          method: "POST",
          headers: { Authorization: `Bearer ${member1Token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ title: "参考文献の検証", references: [reference] }),
        });
        expect(res.status, JSON.stringify(reference)).toBe(400);
      }
    });
  });

  describe("発生箇所（finding_locations）", () => {
    async function withEndpoints() {
      const context = await createFindingsTestApp();
      await context.db
        .update(domains)
        .set({ url: "https://app.example.com/base" })
        .where(eq(domains.id, 10));
      await context.db.insert(endpoints).values([
        { id: 1, domainId: 10, method: "GET", path: "/search" },
        { id: 2, domainId: 10, origin: "https://api.example.com", method: "POST", path: "/login" },
        { id: 3, domainId: 20, method: "GET", path: "/other-domain" },
        { id: 4, domainId: 10, method: "GET", path: "/old", deleted: true, deletedAt: "now" },
      ]);
      const send = (method: string, path: string, body?: unknown) =>
        context.app.request(path, {
          method,
          headers: {
            Authorization: `Bearer ${context.member1Token}`,
            "Content-Type": "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      const storedLocations = (findingId: number) =>
        context.db
          .select({
            endpointId: findingLocations.endpointId,
            parameter: findingLocations.parameter,
          })
          .from(findingLocations)
          .where(eq(findingLocations.findingId, findingId))
          .orderBy(findingLocations.sortOrder);
      return { ...context, send, storedLocations };
    }

    it("入力順に保存し、オリジンが空のエンドポイントはドメインの URL のオリジンで返す", async () => {
      const { send } = await withEndpoints();
      const res = await send("POST", "/api/domains/10/findings", {
        title: "a",
        locations: [
          { endpointId: 2, parameter: " username " },
          { endpointId: 1, parameter: "" },
        ],
      });
      expect(res.status).toBe(201);
      const expected = [
        {
          endpointId: 2,
          method: "POST",
          origin: "https://api.example.com",
          path: "/login",
          parameter: "username",
          role: null,
        },
        {
          endpointId: 1,
          method: "GET",
          origin: "https://app.example.com",
          path: "/search",
          parameter: "",
          role: null,
        },
      ];
      const created = await readJson(res);
      expect(created.locations).toEqual(expected);
      expect((await readJson(await send("GET", `/api/findings/${created.id}`))).locations).toEqual(
        expected,
      );
    });

    it("他のドメイン・存在しない・削除済みのエンドポイントと重複は 400 で、何も保存しない", async () => {
      const { send, db, storedLocations } = await withEndpoints();
      const before = await db.$count(findingsTable);
      for (const endpointId of [3, 999, 4]) {
        const locations = [{ endpointId: 1 }, { endpointId }];
        const created = await send("POST", "/api/domains/10/findings", { title: "a", locations });
        expect(created.status, `作成 ${endpointId}`).toBe(400);
        const updated = await send("PUT", "/api/findings/100", { locations, version: 1 });
        expect(updated.status, `更新 ${endpointId}`).toBe(400);
      }
      const duplicated = [
        { endpointId: 1, parameter: "q" },
        { endpointId: 1, parameter: " q" },
      ];
      expect(
        (await send("POST", "/api/domains/10/findings", { title: "a", locations: duplicated }))
          .status,
      ).toBe(400);
      expect(await db.$count(findingsTable)).toBe(before);
      expect(await storedLocations(100)).toEqual([]);
    });

    it("更新で指定すると置き換え、省略すると保つ", async () => {
      const { send, storedLocations } = await withEndpoints();
      const first = await send("PUT", "/api/findings/100", {
        locations: [
          { endpointId: 1, parameter: "q" },
          { endpointId: 2, parameter: "id" },
        ],
        version: 1,
      });
      expect(first.status).toBe(200);
      const replaced = await send("PUT", "/api/findings/100", {
        locations: [{ endpointId: 2, parameter: "pw" }],
        version: 2,
      });
      expect((await readJson(replaced)).locations).toMatchObject([
        { endpointId: 2, parameter: "pw" },
      ]);

      const kept = await readJson(
        await send("PUT", "/api/findings/100", { title: "t", version: 3 }),
      );
      expect(kept.locations).toMatchObject([{ endpointId: 2, parameter: "pw" }]);
      expect(await storedLocations(100)).toEqual([{ endpointId: 2, parameter: "pw" }]);
    });

    it("version が古い更新は 409 で、発生箇所も変えない", async () => {
      const { send, storedLocations } = await withEndpoints();
      await send("PUT", "/api/findings/100", { locations: [{ endpointId: 1 }], version: 1 });

      const stale = await send("PUT", "/api/findings/100", {
        locations: [{ endpointId: 2, parameter: "x" }],
        version: 1,
      });
      expect(stale.status).toBe(409);
      expect(await storedLocations(100)).toEqual([{ endpointId: 1, parameter: "" }]);
    });

    it("紐づけ済みのエンドポイントは、削除された後も更新で保てる", async () => {
      const { send, db, storedLocations } = await withEndpoints();
      await db.insert(findingLocations).values({ findingId: 100, endpointId: 4, parameter: "p" });

      const res = await send("PUT", "/api/findings/100", {
        locations: [{ endpointId: 4, parameter: "p" }, { endpointId: 1 }],
        version: 1,
      });
      expect(res.status).toBe(200);
      expect(await storedLocations(100)).toEqual([
        { endpointId: 4, parameter: "p" },
        { endpointId: 1, parameter: "" },
      ]);

      // 別の Finding に紐づいているだけの削除済みエンドポイントは、新しく付けられない
      await db
        .insert(findingsTable)
        .values({ id: 400, domainId: 10, title: "別", assignedUserId: 1 });
      const other = await send("PUT", "/api/findings/400", {
        locations: [{ endpointId: 4 }],
        version: 1,
      });
      expect(other.status).toBe(400);
    });

    describe("認可マトリクスのロール", () => {
      async function withRoles() {
        const context = await withEndpoints();
        await context.db.insert(domainRoles).values([
          { id: 1, domainId: 10, name: "一般利用者" },
          { id: 2, domainId: 20, name: "他ドメイン" },
          { id: 3, domainId: 10, name: "旧ロール", deleted: true, deletedAt: "now" },
        ]);
        return context;
      }

      it("ロール付きで保存して名前を返し、同じエンドポイントとパラメータでもロールが違えば重複にしない", async () => {
        const { send } = await withRoles();
        const res = await send("POST", "/api/domains/10/findings", {
          title: "a",
          locations: [{ endpointId: 1, roleId: 1 }, { endpointId: 1 }],
        });
        expect(res.status).toBe(201);
        const created = await readJson(res);
        const expected = [
          { endpointId: 1, role: { id: 1, name: "一般利用者", target: "OWN" } },
          { endpointId: 1, role: null },
        ];
        expect(created.locations).toMatchObject(expected);
        expect(
          (await readJson(await send("GET", `/api/findings/${created.id}`))).locations,
        ).toMatchObject(expected);
      });

      it("他のドメイン・存在しない・削除済みのロールは 400 で、紐づけ済みなら削除後も保てる", async () => {
        const { send, db } = await withRoles();
        for (const roleId of [2, 999, 3]) {
          const locations = [{ endpointId: 1, roleId }];
          const created = await send("POST", "/api/domains/10/findings", { title: "a", locations });
          expect(created.status, `作成 ${roleId}`).toBe(400);
        }
        await db
          .insert(findingLocations)
          .values({ findingId: 100, endpointId: 1, parameter: "", roleId: 3 });
        const kept = await send("PUT", "/api/findings/100", {
          locations: [{ endpointId: 1, roleId: 3 }],
          version: 1,
        });
        expect(kept.status).toBe(200);
        expect((await readJson(kept)).locations).toMatchObject([
          { role: { id: 3, name: "旧ロール" } },
        ]);

        // 別の Finding に紐づいているだけの削除済みロールは、新しく付けられない
        await db
          .insert(findingsTable)
          .values({ id: 400, domainId: 10, title: "別", assignedUserId: 1 });
        const other = await send("PUT", "/api/findings/400", {
          locations: [{ endpointId: 1, roleId: 3 }],
          version: 1,
        });
        expect(other.status).toBe(400);
      });

      it("他の利用者のデータは分割したエンドポイントだけに指定でき、紐づけ済みなら解除後も保てる", async () => {
        const { send, db } = await withRoles();
        const locations = [{ endpointId: 1, roleId: 1, target: "OTHER" }];
        const notSplit = await send("POST", "/api/domains/10/findings", { title: "a", locations });
        expect(notSplit.status).toBe(400);

        await db.insert(authzSplitEndpoints).values({ endpointId: 1 });
        const res = await send("POST", "/api/domains/10/findings", {
          title: "a",
          locations: [...locations, { endpointId: 1, roleId: 1 }],
        });
        expect(res.status).toBe(201);
        const created = await readJson(res);
        const expected = [{ role: { id: 1, target: "OTHER" } }, { role: { id: 1, target: "OWN" } }];
        expect(created.locations).toMatchObject(expected);
        expect(
          (await readJson(await send("GET", `/api/findings/${created.id}`))).locations,
        ).toMatchObject(expected);

        await db.delete(authzSplitEndpoints);
        const kept = await send("PUT", `/api/findings/${created.id}`, {
          locations,
          version: 1,
        });
        expect(kept.status).toBe(200);
        // 確かめてから保存するまでに解除された場合と同じく、保存で分割し直す
        expect(await db.select().from(authzSplitEndpoints)).toEqual([{ endpointId: 1 }]);
      });
    });

    it("ドメイン別一覧だけがメソッドとパスの要約を重複なしで返す", async () => {
      const { send } = await withEndpoints();
      await send("PUT", "/api/findings/100", {
        locations: [
          { endpointId: 2, parameter: "secret" },
          { endpointId: 1 },
          { endpointId: 2, parameter: "user" },
        ],
        version: 1,
      });

      const domainList = await readJson(await send("GET", "/api/domains/10/findings"));
      expect(domainList.items[0].locations).toEqual([
        { method: "POST", path: "/login" },
        { method: "GET", path: "/search" },
      ]);
      const allList = await readJson(await send("GET", "/api/findings"));
      expect(allList.items[0]).not.toHaveProperty("locations");
    });

    it("ドメイン別一覧だけが location でメソッドとパス、またはパラメータ名で検索する", async () => {
      const { send, db } = await withEndpoints();
      await db
        .insert(findingsTable)
        .values({ id: 400, domainId: 10, title: "別", assignedUserId: 1 });
      await db.insert(findingLocations).values([
        { findingId: 100, endpointId: 2, parameter: "user_name" },
        { findingId: 400, endpointId: 1, parameter: "userXname" },
      ]);
      const ids = async (path: string, location: string) =>
        (
          await readJson(await send("GET", `${path}?location=${encodeURIComponent(location)}`))
        ).items
          .map((item: { id: number }) => item.id)
          .sort((a: number, b: number) => a - b);

      expect(await ids("/api/domains/10/findings", "GET /sea")).toEqual([400]);
      expect(await ids("/api/domains/10/findings", "post /login")).toEqual([100]);
      expect(await ids("/api/domains/10/findings", "user_name")).toEqual([100]);
      expect(await ids("/api/findings", "GET /sea")).toEqual([100, 400]);
    });
  });
});
