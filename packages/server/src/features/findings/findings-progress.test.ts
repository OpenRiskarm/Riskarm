import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains, findings as findingsTable } from "../../db/schema";
import {
  createMockNotifications,
  createTestApp,
  getToken,
  readJson,
} from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";
import { findings } from "./index";

async function createProgressTestApp() {
  const mockNotifications = createMockNotifications();
  const { app, db } = createTestApp({
    routes: {
      "/api/findings": findings,
    },
    notifications: mockNotifications,
  });
  await seedUsers(db, [
    { id: 1, username: "assignee", isAdmin: false },
    { id: 2, username: "reviewer", isAdmin: false },
    { id: 3, username: "other_member", isAdmin: false },
    { id: 99, username: "admin_user", isAdmin: true },
  ]);

  await db.insert(domains).values([
    {
      id: 10,
      name: "Target Domain",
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
      title: "Active Finding",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "NOT_STARTED",
      severity: "高",
      feasibility: "高",
      riskLevel: "緊急",
      version: 1,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
    },
    {
      id: 200,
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

  const assigneeToken = await getToken({ id: 1, username: "assignee", isAdmin: false });
  const reviewerToken = await getToken({ id: 2, username: "reviewer", isAdmin: false });
  const otherToken = await getToken({ id: 3, username: "other_member", isAdmin: false });
  const adminToken = await getToken({ id: 99, username: "admin_user", isAdmin: true });

  return { app, assigneeToken, reviewerToken, otherToken, adminToken, db, mockNotifications };
}

describe("Findings Progress & Assignment API", () => {
  describe("PUT /api/findings/:id/progress", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "next", version: 1 }),
      });
      expect(res.status).toBe(401);
    });

    it("allows assignee to advance NOT_STARTED -> WIP and sends Discord notification", async () => {
      const { app, assigneeToken, mockNotifications } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 1 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.status).toBe("WIP");
      expect(data.version).toBe(2);
      expect(data.assignedUser.username).toBe("assignee");
      expect(data.reviewerUser.username).toBe("reviewer");

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "finding.statusChanged",
          actor: "assignee",
          from: "NOT_STARTED",
          to: "WIP",
        }),
      );
    });

    it("allows assignee to advance WIP -> COMPLETED", async () => {
      const { app, assigneeToken, db } = await createProgressTestApp();
      await db
        .update(findingsTable)
        .set({ status: "WIP", version: 2 })
        .where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 2 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.status).toBe("COMPLETED");
      expect(data.version).toBe(3);
    });

    it("denies assignee from advancing COMPLETED -> REVIEWED (only reviewer/admin allowed)", async () => {
      const { app, assigneeToken, db } = await createProgressTestApp();
      await db
        .update(findingsTable)
        .set({ status: "COMPLETED", version: 3 })
        .where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 3 }),
      });

      expect(res.status).toBe(403);
    });

    it("allows reviewer to advance COMPLETED -> REVIEWED", async () => {
      const { app, reviewerToken, db } = await createProgressTestApp();
      await db
        .update(findingsTable)
        .set({ status: "COMPLETED", version: 3 })
        .where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${reviewerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 3 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.status).toBe("REVIEWED");
      expect(data.version).toBe(4);
    });

    it("allows both reviewer and assignee to revert REVIEWED -> COMPLETED", async () => {
      const { app, reviewerToken, assigneeToken, db } = await createProgressTestApp();
      await db
        .update(findingsTable)
        .set({ status: "REVIEWED", version: 4 })
        .where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${reviewerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "prev", version: 4 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.status).toBe("COMPLETED");
      expect(data.version).toBe(5);

      // 担当者による差し戻しも検証
      await db
        .update(findingsTable)
        .set({ status: "REVIEWED", version: 5 })
        .where(eq(findingsTable.id, 100));

      const resAssignee = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "prev", version: 5 }),
      });

      expect(resAssignee.status).toBe(200);
      const dataAssignee = await readJson(resAssignee);
      expect(dataAssignee.status).toBe("COMPLETED");
    });

    it("rejects reviewer reverting COMPLETED -> WIP（担当者の領域）", async () => {
      // レビュアーに許すと、診断中への差し戻しを担当者の関与なく行えてしまう
      const { app, reviewerToken, db, mockNotifications } = await createProgressTestApp();
      await db
        .update(findingsTable)
        .set({ status: "COMPLETED", version: 3 })
        .where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${reviewerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "prev", version: 3 }),
      });

      expect(res.status).toBe(403);
      expect(mockNotifications.events).toEqual([]);
    });

    it("allows reviewer to revert REVIEWED -> COMPLETED", async () => {
      const { app, reviewerToken, db } = await createProgressTestApp();
      await db
        .update(findingsTable)
        .set({ status: "REVIEWED", version: 3 })
        .where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${reviewerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "prev", version: 3 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.status).toBe("COMPLETED");
      expect(data.version).toBe(4);
    });

    it("allows admin to advance NOT_STARTED -> WIP", async () => {
      const { app, adminToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 1 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.status).toBe("WIP");
    });

    it("returns 400 when attempting invalid transition (prev on NOT_STARTED)", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "prev", version: 1 }),
      });

      expect(res.status).toBe(400);
    });

    it("returns 409 Conflict on version mismatch and notifies nothing", async () => {
      const { app, assigneeToken, mockNotifications } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 99 }),
      });

      expect(res.status).toBe(409);
      // 書き込みが起きていないのに通知だけ飛ぶ事故を防ぐ
      expect(mockNotifications.events).toEqual([]);
    });

    it("returns 404 for member when finding is logically deleted", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/200/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 1 }),
      });

      expect(res.status).toBe(404);
    });

    it("returns 404 for member when parent domain is logically deleted", async () => {
      const { app, assigneeToken, db } = await createProgressTestApp();
      await db.update(findingsTable).set({ domainId: 20 }).where(eq(findingsTable.id, 100));

      const res = await app.request("/api/findings/100/progress", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "next", version: 1 }),
      });

      expect(res.status).toBe(404);
    });
  });

  describe("PUT /api/findings/:id/assign", () => {
    it("returns 403 when non-admin attempts to assign", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assignedUserId: 3, version: 1 }),
      });

      expect(res.status).toBe(403);
    });

    it("allows admin to assign a new user and returns updated user info", async () => {
      const { app, adminToken, mockNotifications } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assignedUserId: 3, version: 1 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.assignedUserId).toBe(3);
      expect(data.assignedUser.username).toBe("other_member");
      expect(data.version).toBe(2);

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "finding.assigneeChanged",
          // 実行者は admin。担当者名で上書きされていないこと
          actor: "admin_user",
          assignee: "other_member",
        }),
      );
    });

    it("allows admin to clear assignee with null", async () => {
      const { app, adminToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assignedUserId: null, version: 1 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.assignedUserId).toBeNull();
      expect(data.assignedUser).toBeNull();
    });

    it("現レビュアーを担当者に設定できる（担当者とレビュアーの入れ替えを妨げない）", async () => {
      // 禁止すると担当者とレビュアーの入れ替えが2手で行えなくなる
      const { app, adminToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        // finding 100 のレビュアーは user id 2
        body: JSON.stringify({ assignedUserId: 2, version: 1 }),
      });

      expect(res.status).toBe(200);
      expect((await readJson(res)).assignedUserId).toBe(2);
    });

    it("returns 404 when target user does not exist", async () => {
      const { app, adminToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assignedUserId: 9999, version: 1 }),
      });

      expect(res.status).toBe(404);
    });

    it("returns 409 Conflict on version mismatch", async () => {
      const { app, adminToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assignedUserId: 3, version: 99 }),
      });

      expect(res.status).toBe(409);
    });
  });

  describe("PUT /api/findings/:id/assign-reviewer", () => {
    it("allows assignee to assign reviewer (other than self)", async () => {
      const { app, assigneeToken, mockNotifications } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: 3, version: 1 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.reviewerUserId).toBe(3);
      expect(data.reviewerUser.username).toBe("other_member");
      expect(data.version).toBe(2);

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "finding.reviewerChanged",
          // 実行者は assignee。レビュアー名で上書きされていないこと
          actor: "assignee",
          reviewer: "other_member",
        }),
      );
    });

    it("レビュアー解除でも reviewer: null のイベントを送る", async () => {
      const { app, assigneeToken, mockNotifications } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: null, version: 1 }),
      });

      expect(res.status).toBe(200);
      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({ kind: "finding.reviewerChanged", reviewer: null }),
      );
    });

    it("returns 400 when assignee tries to assign themselves as reviewer", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        // 担当者は user id 1
        body: JSON.stringify({ reviewerUserId: 1, version: 1 }),
      });

      expect(res.status).toBe(400);
      const data = await readJson(res);
      expect(data.error).toContain("担当者");
    });

    it("管理者は担当者をそのままレビュアーにできる", async () => {
      const { app, adminToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        // 担当者は user id 1
        body: JSON.stringify({ reviewerUserId: 1, version: 1 }),
      });

      expect(res.status).toBe(200);
      expect((await readJson(res)).reviewerUserId).toBe(1);
    });

    it("returns 403 when unrelated member tries to assign reviewer", async () => {
      const { app, otherToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${otherToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: 2, version: 1 }),
      });

      expect(res.status).toBe(403);
    });

    it("allows admin to assign reviewer", async () => {
      const { app, adminToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: 3, version: 1 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.reviewerUserId).toBe(3);
    });

    it("allows clearing reviewer with null", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: null, version: 1 }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.reviewerUserId).toBeNull();
      expect(data.reviewerUser).toBeNull();
    });

    it("returns 404 when reviewer user does not exist", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: 9999, version: 1 }),
      });

      expect(res.status).toBe(404);
    });

    it("returns 409 Conflict on version mismatch", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/100/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: 3, version: 99 }),
      });

      expect(res.status).toBe(409);
    });

    it("returns 404 for member when finding is logically deleted", async () => {
      const { app, assigneeToken } = await createProgressTestApp();
      const res = await app.request("/api/findings/200/assign-reviewer", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${assigneeToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewerUserId: 3, version: 1 }),
      });

      expect(res.status).toBe(404);
    });
  });
});
