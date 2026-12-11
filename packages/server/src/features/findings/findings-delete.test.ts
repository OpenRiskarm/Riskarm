import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  authzSplitEndpoints,
  domainRoles,
  domains,
  endpoints,
  findingLocations,
  findings as findingsTable,
} from "../../db/schema";
import {
  createMockNotifications,
  createTestApp,
  getToken,
  readJson,
} from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";
import { findings } from "./index";

async function createDeleteTestApp() {
  const mockNotifications = createMockNotifications();
  const { app, db } = createTestApp({
    routes: {
      "/api/findings": findings,
    },
    notifications: mockNotifications,
  });
  await seedUsers(db, [
    { id: 1, username: "diagnoser", isAdmin: false },
    { id: 2, username: "reviewer", isAdmin: false },
    { id: 99, username: "admin_user", isAdmin: true },
  ]);

  await db.insert(domains).values([
    {
      id: 10,
      name: "Target Domain",
      createdAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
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
      version: 2,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    },
  ]);

  const memberToken = await getToken({ id: 1, username: "diagnoser", isAdmin: false });
  const adminToken = await getToken({ id: 99, username: "admin_user", isAdmin: true });

  return { app, memberToken, adminToken, db, mockNotifications };
}

describe("Findings Delete and Restore API", () => {
  describe("DELETE /api/findings/:id", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createDeleteTestApp();
      const res = await app.request("/api/findings/100", { method: "DELETE" });
      expect(res.status).toBe(401);
    });

    it("returns 403 when general member attempts to delete", async () => {
      const { app, memberToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/100", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(403);
    });

    it("returns 400 for invalid ID parameter", async () => {
      const { app, adminToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/not-a-number", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(400);
    });

    it("returns 404 when finding does not exist", async () => {
      const { app, adminToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/9999", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(404);
    });

    it("削除済みの再削除は冪等に 200", async () => {
      const { app, adminToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/200", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual({ success: true, id: 200 });
    });

    it("allows admin to delete finding, increments version, sends Discord notification, and hides from member", async () => {
      const { app, adminToken, memberToken, db, mockNotifications } = await createDeleteTestApp();
      const res = await app.request("/api/findings/100", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data).toEqual({ success: true, id: 100 });

      const [record] = await db.select().from(findingsTable).where(eq(findingsTable.id, 100)).all();
      expect(record.deleted).toBe(true);
      expect(record.deletedAt).toBeTruthy();
      expect(record.version).toBe(2);

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "finding.deleted",
          actor: "admin_user",
          finding: expect.objectContaining({ title: "Active Finding" }),
        }),
      );

      // 一般メンバーから見えなくなること (404)
      const getRes = await app.request("/api/findings/100", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(getRes.status).toBe(404);
    });
  });

  describe("PUT /api/findings/:id/restore", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createDeleteTestApp();
      const res = await app.request("/api/findings/200/restore", { method: "PUT" });
      expect(res.status).toBe(401);
    });

    it("returns 403 when general member attempts to restore", async () => {
      const { app, memberToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/200/restore", {
        method: "PUT",
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(403);
    });

    it("returns 400 for invalid ID parameter", async () => {
      const { app, adminToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/invalid-id/restore", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(400);
    });

    it("returns 404 when finding does not exist", async () => {
      const { app, adminToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/9999/restore", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(404);
    });

    it("他の利用者のデータに紐づく Finding を復元すると、分割を解除したエンドポイントを分割し直す", async () => {
      const { app, adminToken, db } = await createDeleteTestApp();
      await db.insert(endpoints).values({ id: 1, domainId: 10, method: "GET", path: "/a" });
      await db.insert(domainRoles).values({ id: 1, domainId: 10, name: "一般" });
      await db
        .insert(findingLocations)
        .values({ findingId: 200, endpointId: 1, roleId: 1, target: "OTHER" });
      const res = await app.request("/api/findings/200/restore", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(200);
      expect(await db.select().from(authzSplitEndpoints)).toEqual([{ endpointId: 1 }]);
    });

    it("未削除の復元は冪等に 200", async () => {
      const { app, adminToken } = await createDeleteTestApp();
      const res = await app.request("/api/findings/100/restore", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(200);
      expect((await readJson(res)).deleted).toBe(false);
    });

    it("allows admin to restore finding, increments version, sends Discord notification, and makes it visible to member", async () => {
      const { app, adminToken, memberToken, db, mockNotifications } = await createDeleteTestApp();
      const res = await app.request("/api/findings/200/restore", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.id).toBe(200);
      expect(data.deleted).toBe(false);
      expect(data.deletedAt).toBeNull();
      expect(data.version).toBe(3);
      expect(data.domain.name).toBe("Target Domain");
      expect(data.assignedUser.username).toBe("diagnoser");
      expect(data.reviewerUser.username).toBe("reviewer");

      const [record] = await db.select().from(findingsTable).where(eq(findingsTable.id, 200)).all();
      expect(record.deleted).toBe(false);
      expect(record.deletedAt).toBeNull();
      expect(record.version).toBe(3);

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "finding.restored",
          actor: "admin_user",
          finding: expect.objectContaining({ title: "Deleted Finding" }),
        }),
      );

      // 一般メンバーから閲覧可能になること (200)
      const getRes = await app.request("/api/findings/200", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(getRes.status).toBe(200);
    });

    it("restores finding with null assignee and reviewer", async () => {
      const { app, adminToken, db } = await createDeleteTestApp();
      await db.insert(findingsTable).values({
        id: 300,
        title: "Unassigned Deleted Finding",
        domainId: 10,
        assignedUserId: null,
        reviewerUserId: null,
        status: "NOT_STARTED",
        severity: "低",
        feasibility: "低",
        riskLevel: "低",
        version: 1,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-01T00:00:00.000Z",
        deleted: true,
        deletedAt: "2026-09-02T00:00:00.000Z",
      });

      const res = await app.request("/api/findings/300/restore", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.id).toBe(300);
      expect(data.assignedUser).toBeNull();
      expect(data.reviewerUser).toBeNull();
    });
  });
});
