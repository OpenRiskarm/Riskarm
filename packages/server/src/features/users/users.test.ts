import { ADMIN_REQUIRED, userListResponseSchema } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { domains, findings, users } from "../../db/schema";
import {
  createTestApiToken,
  createTestApp,
  getToken,
  type MockNotifications,
  readJson,
} from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { users as usersRouter } from "./index";

async function createUsersTestApp() {
  const { app, db, sqlite, notifications } = createTestApp({
    routes: { "/api/users": usersRouter },
  });

  await seedUsers(db, [
    {
      id: 1,
      username: "member",
      isAdmin: false,
    },
    {
      id: 2,
      username: "admin1",
      isAdmin: true,
    },
    {
      id: 3,
      username: "admin2",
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

  await db.insert(findings).values([
    {
      id: 100,
      title: "Active Finding",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "COMPLETED",
      deleted: false,
    },
    {
      id: 200,
      title: "Finding in Deleted Domain",
      domainId: 20,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "COMPLETED",
      notFound: true,
      deleted: false,
    },
    {
      id: 400,
      title: "Reviewed Finding",
      domainId: 10,
      reviewerUserId: 2,
      status: "REVIEWED",
      deleted: false,
    },
    {
      id: 300,
      title: "Deleted Finding",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "COMPLETED",
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    },
  ]);

  const memberToken = await getToken(MEMBER);
  const admin1Token = await getToken(ADMIN);

  return {
    app,
    memberToken,
    admin1Token,
    db,
    sqlite,
    notifications: notifications as MockNotifications,
  };
}

/**
 * 認証の後、次の update の直前に admin1 を管理者から外す。
 * 認証の確認と書き込みの間に、別の管理者が admin1 を外した競合を再現する
 */
function demoteAdmin1BeforeNextUpdate(context: Awaited<ReturnType<typeof createUsersTestApp>>) {
  const { db, sqlite } = context;
  const original = db.update.bind(db);
  vi.spyOn(db, "update").mockImplementationOnce(((...args: Parameters<typeof original>) => {
    sqlite.prepare("UPDATE users SET is_admin = 0 WHERE id = 2").run();
    return original(...args);
  }) as typeof original);
}

async function isAdminOf(context: Awaited<ReturnType<typeof createUsersTestApp>>, id: number) {
  const row = await context.db
    .select({ isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, id))
    .get();
  return row?.isAdmin;
}

describe("Users API", () => {
  describe("GET /api/users", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createUsersTestApp();
      const res = await app.request("/api/users");
      expect(res.status).toBe(401);
    });

    it("一覧は管理者だけが取得でき、ページングと検索ができる", async () => {
      const { app, memberToken, admin1Token } = await createUsersTestApp();
      const member = await app.request("/api/users", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(member.status).toBe(403);

      const list = async (query: string) =>
        userListResponseSchema.parse(
          await readJson(
            await app.request(`/api/users?${query}`, {
              headers: { Authorization: `Bearer ${admin1Token}` },
            }),
          ),
        );
      const all = await list("");
      expect(all.items.map((u) => u.username)).toEqual(["admin1", "admin2", "member"]);
      expect(all.items[0]).not.toHaveProperty("passwordHash");
      expect((await list("sort=isAdmin&order=desc")).items.map((u) => u.id)).toEqual([2, 3, 1]);
      expect((await list("q=mem")).items.map((u) => u.id)).toEqual([1]);
      expect((await list("username=ADMIN")).items.map((u) => u.id)).toEqual([2, 3]);
      expect((await list("isAdmin=false")).items.map((u) => u.id)).toEqual([1]);
    });
  });

  describe("GET /api/users/options", () => {
    it("一般ユーザーも名前順の選択肢を取得できる", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/options", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(await readJson(res)).toEqual([
        { id: 2, label: "admin1" },
        { id: 3, label: "admin2" },
        { id: 1, label: "member" },
      ]);
    });
  });

  describe("GET /api/users/:id", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createUsersTestApp();
      const res = await app.request("/api/users/1");
      expect(res.status).toBe(401);
    });

    it("returns user detail for valid id", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/1", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });

      expect(res.status).toBe(200);
      const data = (await readJson(res)) as { id: number; username: string; isAdmin: boolean };
      expect(data.id).toBe(1);
      expect(data.username).toBe("member");
      expect(data.isAdmin).toBe(false);
      expect(data).not.toHaveProperty("passwordHash");
    });

    it("returns 404 for non-existent user", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/999", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });

      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid id format", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/invalid", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });

      expect(res.status).toBe(400);
    });
  });

  describe("POST /api/users", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createUsersTestApp();
      const res = await app.request("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "newuser", password: "password123" }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 when non-admin member attempts to create user", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${memberToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username: "newuser", password: "password123" }),
      });
      expect(res.status).toBe(403);
    });

    it("allows admin to create a new user", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${admin1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: "tester",
          password: "password123",
          isAdmin: false,
        }),
      });

      expect(res.status).toBe(201);
      const data = (await readJson(res)) as { id: number; username: string; isAdmin: boolean };
      expect(data.username).toBe("tester");
      expect(data.isAdmin).toBe(false);
      expect(data).not.toHaveProperty("passwordHash");
    });

    it("returns 409 when username already exists", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${admin1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: "member",
          password: "password123",
        }),
      });

      expect(res.status).toBe(409);
    });

    it("returns 400 when validation fails", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${admin1Token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: "shortpw",
          password: "123",
        }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe("DELETE /api/users/:id", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createUsersTestApp();
      const res = await app.request("/api/users/1", { method: "DELETE" });
      expect(res.status).toBe(401);
    });

    it("returns 403 when non-admin member attempts to delete user", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/1", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(403);
    });

    it("returns 400 when admin attempts to delete their own account", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users/2", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${admin1Token}` },
      });
      expect(res.status).toBe(400);
      const data = (await readJson(res)) as { error: string };
      expect(data.error).toBe("自身のユーザーアカウントは削除できません");
    });

    it("allows admin to delete another user and sets assigned and reviewer to null", async () => {
      const { app, admin1Token, db } = await createUsersTestApp();
      const res = await app.request("/api/users/1", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${admin1Token}` },
      });

      expect(res.status).toBe(200);
      const data = (await readJson(res)) as { success: boolean; id: number };
      expect(data.success).toBe(true);
      expect(data.id).toBe(1);

      const getRes = await app.request("/api/users/1", {
        headers: { Authorization: `Bearer ${admin1Token}` },
      });
      expect(getRes.status).toBe(404);

      const finding100 = await db.select().from(findings).where(eq(findings.id, 100)).get();
      expect(finding100?.assignedUserId).toBeNull();

      // reviewer の削除時 null セットを検証
      await db.update(findings).set({ reviewerUserId: 3 }).where(eq(findings.id, 100));
      await app.request("/api/users/3", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${admin1Token}` },
      });
      const findingAfterAdmin3 = await db.select().from(findings).where(eq(findings.id, 100)).get();
      expect(findingAfterAdmin3?.reviewerUserId).toBeNull();
    });

    it("returns 404 for non-existent user", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users/999", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${admin1Token}` },
      });
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/users/:id/findings", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createUsersTestApp();
      const res = await app.request("/api/users/1/findings");
      expect(res.status).toBe(401);
    });

    it("returns 400 for invalid id format", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/abc/findings", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(400);
    });

    it("returns findings in active domains and excludes deleted findings for member", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/1/findings", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });

      expect(res.status).toBe(200);
      const data = (await readJson(res)).items as Array<{
        id: number;
        title: string;
        domain: { id: number; name: string };
      }>;
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(1);
      expect(data[0].id).toBe(100);
      expect(data[0].domain.name).toBe("Active Domain");
    });

    it("returns all findings including deleted domains for admin", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users/1/findings", {
        headers: { Authorization: `Bearer ${admin1Token}` },
      });

      expect(res.status).toBe(200);
      const data = (await readJson(res)).items as Array<{ id: number; title: string }>;
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(2);
    });

    it("未検出の所見かどうかを一覧で見分けられるよう notFound を返す", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users/1/findings", {
        headers: { Authorization: `Bearer ${admin1Token}` },
      });

      const data = (await readJson(res)).items as Array<{ id: number; notFound: boolean }>;
      expect(data.find((f) => f.id === 100)?.notFound).toBe(false);
      expect(data.find((f) => f.id === 200)?.notFound).toBe(true);
    });

    it("returns 404 for non-existent user", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/999/findings", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/users/:id/reviews", () => {
    it("returns 401 when unauthorized", async () => {
      const { app } = await createUsersTestApp();
      const res = await app.request("/api/users/2/reviews");
      expect(res.status).toBe(401);
    });

    it("returns 400 for invalid id format", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/abc/reviews", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(400);
    });

    it("レビュー待ち（COMPLETED）の Finding だけを返す", async () => {
      const { app, admin1Token, db } = await createUsersTestApp();
      await db.update(findings).set({ status: "WIP" }).where(eq(findings.id, 200));
      const res = await app.request("/api/users/2/reviews", {
        headers: { Authorization: `Bearer ${admin1Token}` },
      });

      const data = (await readJson(res)).items as Array<{ id: number }>;
      expect(data.map((f) => f.id)).toEqual([100]);
    });

    it("returns review findings in active domains for member", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/2/reviews", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });

      expect(res.status).toBe(200);
      const data = (await readJson(res)).items as Array<{
        id: number;
        title: string;
        domain: { id: number; name: string };
      }>;
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(1);
      expect(data[0].id).toBe(100);
      expect(data[0].domain.name).toBe("Active Domain");
    });

    it("returns all review findings including deleted domains for admin", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users/2/reviews", {
        headers: { Authorization: `Bearer ${admin1Token}` },
      });

      expect(res.status).toBe(200);
      const data = (await readJson(res)).items as Array<{ id: number; title: string }>;
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(2);
    });

    it("ドメイン名の部分一致とドメインの id で検索できる", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const ids = async (query: string) => {
        const res = await app.request(`/api/users/2/reviews?${query}`, {
          headers: { Authorization: `Bearer ${admin1Token}` },
        });
        return ((await readJson(res)).items as Array<{ id: number }>).map((f) => f.id);
      };

      expect(await ids("domain=active")).toEqual([100]);
      expect(await ids("domainId=20")).toEqual([200]);
      expect(await ids("domain=none")).toEqual([]);
    });

    it("レビュー一覧でも notFound を返す", async () => {
      const { app, admin1Token } = await createUsersTestApp();
      const res = await app.request("/api/users/2/reviews", {
        headers: { Authorization: `Bearer ${admin1Token}` },
      });

      const data = (await readJson(res)).items as Array<{ id: number; notFound: boolean }>;
      expect(data.find((f) => f.id === 100)?.notFound).toBe(false);
      expect(data.find((f) => f.id === 200)?.notFound).toBe(true);
    });

    it("returns 404 for non-existent user", async () => {
      const { app, memberToken } = await createUsersTestApp();
      const res = await app.request("/api/users/999/reviews", {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(404);
    });
  });

  describe("PUT /api/users/:id/role", () => {
    const putRole = (
      context: Awaited<ReturnType<typeof createUsersTestApp>>,
      id: number,
      body: unknown,
      token = context.admin1Token,
    ) =>
      context.app.request(`/api/users/${id}/role`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    it("管理者は他のユーザーを管理者にでき、管理者から外せる", async () => {
      const context = await createUsersTestApp();

      const promoted = await putRole(context, 1, { isAdmin: true });
      expect(promoted.status).toBe(200);
      expect(await readJson(promoted)).toEqual({ id: 1, username: "member", isAdmin: true });
      expect(await isAdminOf(context, 1)).toBe(true);

      const demoted = await putRole(context, 3, { isAdmin: false });
      expect(demoted.status).toBe(200);
      expect(await isAdminOf(context, 3)).toBe(false);

      expect(context.notifications.events).toEqual([
        { kind: "user.roleChanged", actor: "admin1", user: "member", isAdmin: true },
        { kind: "user.roleChanged", actor: "admin1", user: "admin2", isAdmin: false },
      ]);
    });

    it("今と同じ権限への変更は 200 で今の状態を返し、通知しない", async () => {
      const context = await createUsersTestApp();

      const res = await putRole(context, 3, { isAdmin: true });
      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual({ id: 3, username: "admin2", isAdmin: true });
      expect(context.notifications.events).toEqual([]);
    });

    it("自分の権限は変更できない", async () => {
      const context = await createUsersTestApp();
      const res = await putRole(context, 2, { isAdmin: false });
      expect(res.status).toBe(400);
      expect(await isAdminOf(context, 2)).toBe(true);
    });

    it("管理者以外と API トークンは 403", async () => {
      const context = await createUsersTestApp();
      const member = await putRole(context, 3, { isAdmin: false }, context.memberToken);
      expect(member.status).toBe(403);

      const apiToken = await createTestApiToken(context.db, 2);
      const token = await putRole(context, 1, { isAdmin: true }, apiToken);
      expect(token.status).toBe(403);
      expect(await isAdminOf(context, 1)).toBe(false);
      expect(await isAdminOf(context, 3)).toBe(true);
    });

    it("存在しないユーザーは 404、isAdmin が無ければ 400", async () => {
      const context = await createUsersTestApp();
      expect((await putRole(context, 999, { isAdmin: true })).status).toBe(404);
      expect((await putRole(context, 1, {})).status).toBe(400);
    });

    it("認証の後に管理者から外されていたら 403 にし、対象を変更しない", async () => {
      const context = await createUsersTestApp();
      demoteAdmin1BeforeNextUpdate(context);

      const res = await putRole(context, 3, { isAdmin: false });
      expect(res.status).toBe(403);
      expect(await readJson(res)).toEqual(ADMIN_REQUIRED);
      expect(await isAdminOf(context, 3)).toBe(true);
      expect(context.notifications.events).toEqual([]);
    });
  });

  describe("DELETE /api/users/:id の競合", () => {
    it("認証の後に管理者から外されていたら 403 にし、ユーザーと割り当てを残す", async () => {
      const context = await createUsersTestApp();
      demoteAdmin1BeforeNextUpdate(context);

      const res = await context.app.request("/api/users/1", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${context.admin1Token}` },
      });
      expect(res.status).toBe(403);
      expect(await readJson(res)).toEqual(ADMIN_REQUIRED);
      const member = await context.db.select().from(users).where(eq(users.id, 1)).get();
      expect(member).toBeDefined();
      const finding = await context.db.select().from(findings).where(eq(findings.id, 100)).get();
      expect(finding?.assignedUserId).toBe(1);
    });
  });
});
