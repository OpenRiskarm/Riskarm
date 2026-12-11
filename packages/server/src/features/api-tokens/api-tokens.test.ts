import {
  ADMIN_REQUIRED,
  type CreateApiTokenResponse,
  READ_ONLY_TOKEN,
  SESSION_REQUIRED,
} from "@riskarm/shared";
import { describe, expect, it, vi } from "vitest";
import { apiRoutes } from "../../routes";
import {
  createTestApiToken,
  createTestApp,
  getAuthHeader,
  type MockNotifications,
  readJson,
} from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";

const alice = { id: 1, username: "alice", isAdmin: false };
const bob = { id: 2, username: "bob", isAdmin: false };
const admin = { id: 3, username: "admin", isAdmin: true };

async function setup() {
  const ctx = createTestApp({ routes: apiRoutes });
  await seedUsers(ctx.db, [alice, bob, admin]);
  return { ...ctx, notifications: ctx.notifications as MockNotifications };
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function createToken(
  app: Awaited<ReturnType<typeof setup>>["app"],
  body: unknown,
  user = alice,
) {
  return app.request("/api/api-tokens", {
    method: "POST",
    headers: { Authorization: await getAuthHeader(user), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("個人用 API トークン", () => {
  it("作成したトークンで認証でき、一覧にはハッシュも平文も含まれない", async () => {
    const { app, notifications } = await setup();

    const res = await createToken(app, { name: "CLI", expiresInDays: 90 });
    expect(res.status).toBe(201);
    const created = await readJson<CreateApiTokenResponse>(res);
    expect(created.token).toMatch(/^rk_[A-Za-z0-9_-]{43}$/);
    const days = (Date.parse(created.expiresAt) - Date.parse(created.createdAt)) / 86_400_000;
    expect(days).toBe(90);
    expect(notifications.events).toContainEqual({
      kind: "apiToken.created",
      actor: "alice",
      name: "CLI",
    });

    const check = await app.request("/api/auth/check", { headers: bearer(created.token) });
    expect(check.status).toBe(200);
    expect(await readJson(check)).toEqual(alice);

    const list = await app.request("/api/api-tokens", {
      headers: { Authorization: await getAuthHeader(alice) },
    });
    expect(await readJson(list)).toEqual([
      {
        id: created.id,
        name: "CLI",
        admin: false,
        readOnly: false,
        createdAt: created.createdAt,
        expiresAt: created.expiresAt,
      },
    ]);
  });

  it("選択肢にない有効期限は 400", async () => {
    const { app } = await setup();
    const res = await createToken(app, { name: "CLI", expiresInDays: 7 });
    expect(res.status).toBe(400);
  });

  it("一覧は自分のトークンだけを返す", async () => {
    const { app, db } = await setup();
    await createTestApiToken(db, bob.id, { name: "bob" });
    await createTestApiToken(db, alice.id, { name: "alice" });

    const res = await app.request("/api/api-tokens", {
      headers: { Authorization: await getAuthHeader(alice) },
    });
    const names = (await readJson<{ name: string }[]>(res)).map((token) => token.name);
    expect(names).toEqual(["alice"]);
  });

  it("期限切れのトークンは 401", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, alice.id, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    const res = await app.request("/api/auth/check", { headers: bearer(token) });
    expect(res.status).toBe(401);
  });

  it("削除したトークンは 401 になり、他人のトークンは削除できない", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, alice.id);
    const bobToken = await createTestApiToken(db, bob.id);
    const [aliceRow, bobRow] = await db.query.apiTokens.findMany({
      orderBy: (t, { asc }) => asc(t.id),
    });

    const forbidden = await app.request(`/api/api-tokens/${bobRow.id}`, {
      method: "DELETE",
      headers: { Authorization: await getAuthHeader(alice) },
    });
    expect(forbidden.status).toBe(404);
    const stillValid = await app.request("/api/auth/check", { headers: bearer(bobToken) });
    expect(stillValid.status).toBe(200);

    const deleted = await app.request(`/api/api-tokens/${aliceRow.id}`, {
      method: "DELETE",
      headers: { Authorization: await getAuthHeader(alice) },
    });
    expect(deleted.status).toBe(200);
    const res = await app.request("/api/auth/check", { headers: bearer(token) });
    expect(res.status).toBe(401);
  });

  it("パスワードを変更すると、そのユーザーのトークンはすべて使えなくなる", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, alice.id);
    const bobToken = await createTestApiToken(db, bob.id);

    const res = await app.request(`/api/users/${alice.id}/password`, {
      method: "PUT",
      headers: { Authorization: await getAuthHeader(admin), "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: "new-password-123" }),
    });
    expect(res.status).toBe(200);

    const check = await app.request("/api/auth/check", { headers: bearer(token) });
    expect(check.status).toBe(401);
    const other = await app.request("/api/auth/check", { headers: bearer(bobToken) });
    expect(other.status).toBe(200);
  });

  it("トークンではトークンの管理、パスワードの変更、ログアウトができない", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, alice.id);

    const list = await app.request("/api/api-tokens", { headers: bearer(token) });
    expect(list.status).toBe(403);

    const password = await app.request(`/api/users/${alice.id}/password`, {
      method: "PUT",
      headers: { ...bearer(token), "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: "x", newPassword: "new-password-123" }),
    });
    expect(password.status).toBe(403);

    // トークンは有効なまま残るので、ログアウトの通知を送らせない
    const logout = await app.request("/api/auth/logout", {
      method: "POST",
      headers: bearer(token),
    });
    expect(logout.status).toBe(403);
  });

  it("管理者のトークンでも管理者用の操作はできない", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, admin.id);

    const check = await app.request("/api/auth/check", { headers: bearer(token) });
    expect(await readJson(check)).toEqual({ ...admin, isAdmin: false });

    const createUser = await app.request("/api/users", {
      method: "POST",
      headers: { ...bearer(token), "Content-Type": "application/json" },
      body: JSON.stringify({ username: "mallory", password: "password-1234", isAdmin: true }),
    });
    expect(createUser.status).toBe(403);
  });
});

describe("管理者の権限を持つ API トークン", () => {
  const json = { "Content-Type": "application/json" };

  it("管理者が admin を指定して作ると、管理者として認証され、一覧と通知に示す", async () => {
    const { app, notifications } = await setup();

    const res = await createToken(app, { name: "sync", expiresInDays: 30, admin: true }, admin);
    expect(res.status).toBe(201);
    const created = await readJson<CreateApiTokenResponse>(res);
    expect(created.admin).toBe(true);

    const check = await app.request("/api/auth/check", { headers: bearer(created.token) });
    expect(await readJson(check)).toEqual(admin);
    const list = await app.request("/api/api-tokens", {
      headers: { Authorization: await getAuthHeader(admin) },
    });
    expect(await readJson(list)).toMatchObject([{ name: "sync", admin: true }]);
    expect(notifications.events).toContainEqual({
      kind: "apiToken.created",
      actor: "admin",
      name: "sync",
      admin: true,
    });
  });

  it("一般のユーザーは admin を指定して作れない", async () => {
    const { app, db } = await setup();

    const res = await createToken(app, { name: "sync", expiresInDays: 30, admin: true }, alice);

    expect(res.status).toBe(403);
    expect(await readJson(res)).toEqual(ADMIN_REQUIRED);
    expect(await db.query.apiTokens.findMany()).toEqual([]);
  });

  it("他のユーザーのトークンには admin を指定できない", async () => {
    const { app, db } = await setup();
    await seedUsers(db, [{ id: 4, username: "admin2", isAdmin: true }]);

    const res = await app.request("/api/users/4/api-tokens", {
      method: "POST",
      headers: { Authorization: await getAuthHeader(admin), ...json },
      body: JSON.stringify({ name: "sync", expiresInDays: 30, admin: true }),
    });

    expect(res.status).toBe(400);
    expect(await db.query.apiTokens.findMany()).toEqual([]);
  });

  // 漏れたトークンで管理者のアカウントを作ってログインされると、セッション専用の操作まで行える
  it("ユーザーの管理と設定は、管理者のトークンでも行えない", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, admin.id, { admin: true });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: { ...bearer(token), ...json },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const responses = await Promise.all([
      send("GET", "/api/users"),
      send("POST", "/api/users", { username: "mallory", password: "password-1234", isAdmin: true }),
      send("DELETE", `/api/users/${alice.id}`),
      send("PUT", `/api/users/${alice.id}/role`, { isAdmin: true }),
      send("PUT", `/api/users/${alice.id}/password`, { newPassword: "new-password-123" }),
      send("GET", `/api/users/${alice.id}/api-tokens`),
      send("POST", `/api/users/${alice.id}/api-tokens`, { name: "x", expiresInDays: 30 }),
      send("DELETE", `/api/users/${alice.id}/api-tokens/1`),
      send("GET", "/api/api-tokens"),
      send("POST", "/api/api-tokens", { name: "x", expiresInDays: 30, admin: true }),
      send("GET", "/api/settings"),
      send("PUT", "/api/settings", {}),
      send("GET", "/api/settings/channels"),
      send("POST", "/api/settings/channels", {}),
      send("PUT", "/api/settings/channels/1", {}),
      send("DELETE", "/api/settings/channels/1"),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(await readJson(res)).toEqual(SESSION_REQUIRED);
    }
    expect(await db.query.users.findMany()).toHaveLength(3);
    expect(await db.query.apiTokens.findMany()).toHaveLength(1);
  });

  it("admin の付いたトークンでも、所有者が管理者でなければ管理者として扱わない", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, alice.id, { admin: true });

    const check = await app.request("/api/auth/check", { headers: bearer(token) });

    expect(await readJson(check)).toEqual(alice);
  });

  it("管理者から外すとトークンの admin も外れ、管理者に戻しても戻らない", async () => {
    const { app, db } = await setup();
    await seedUsers(db, [{ id: 4, username: "admin2", isAdmin: true }]);
    const token = await createTestApiToken(db, 4, { admin: true });
    const setRole = async (isAdmin: boolean) =>
      app.request("/api/users/4/role", {
        method: "PUT",
        headers: { Authorization: await getAuthHeader(admin), ...json },
        body: JSON.stringify({ isAdmin }),
      });
    const isAdminByToken = async () =>
      (await readJson(await app.request("/api/auth/check", { headers: bearer(token) }))).isAdmin;

    expect(await isAdminByToken()).toBe(true);
    expect((await setRole(false)).status).toBe(200);
    expect(await isAdminByToken()).toBe(false);
    expect((await setRole(true)).status).toBe(200);
    expect(await isAdminByToken()).toBe(false);
  });

  it("操作者が管理者から外された後の作成は 403 にし、作らない", async () => {
    const { app, db, sqlite } = await setup();
    const original = db.insert.bind(db);
    vi.spyOn(db, "insert").mockImplementationOnce(((...args: Parameters<typeof original>) => {
      sqlite.prepare(`UPDATE users SET is_admin = 0 WHERE id = ${admin.id}`).run();
      return original(...(args as [never]));
    }) as never);

    const res = await createToken(app, { name: "sync", expiresInDays: 30, admin: true }, admin);

    expect(res.status).toBe(403);
    expect(await db.query.apiTokens.findMany()).toEqual([]);
  });
});

describe("読み取り専用の API トークン", () => {
  const json = { "Content-Type": "application/json" };
  const send = (
    app: Awaited<ReturnType<typeof setup>>["app"],
    token: string,
    method: string,
    path: string,
  ) =>
    app.request(path, {
      method,
      headers: { ...bearer(token), ...json },
      body: method === "GET" || method === "DELETE" ? undefined : "{}",
    });

  it("readOnly を指定して作ると、応答と一覧と通知に示す", async () => {
    const { app, notifications } = await setup();

    const res = await createToken(app, { name: "ro", expiresInDays: 30, readOnly: true });
    expect(res.status).toBe(201);
    expect((await readJson<CreateApiTokenResponse>(res)).readOnly).toBe(true);

    const list = await app.request("/api/api-tokens", {
      headers: { Authorization: await getAuthHeader(alice) },
    });
    expect(await readJson(list)).toMatchObject([{ name: "ro", readOnly: true }]);
    expect(notifications.events).toContainEqual({
      kind: "apiToken.created",
      actor: "alice",
      name: "ro",
      readOnly: true,
    });
  });

  it("管理者は他のユーザーの読み取り専用のトークンを発行できる", async () => {
    const { app, notifications } = await setup();

    const res = await app.request(`/api/users/${bob.id}/api-tokens`, {
      method: "POST",
      headers: { Authorization: await getAuthHeader(admin), ...json },
      body: JSON.stringify({ name: "ro", expiresInDays: 30, readOnly: true }),
    });
    expect(res.status).toBe(201);
    expect((await readJson<CreateApiTokenResponse>(res)).readOnly).toBe(true);

    const list = await app.request(`/api/users/${bob.id}/api-tokens`, {
      headers: { Authorization: await getAuthHeader(admin) },
    });
    expect(await readJson(list)).toMatchObject([{ name: "ro", readOnly: true }]);
    expect(notifications.events).toContainEqual({
      kind: "apiToken.created",
      actor: "admin",
      owner: "bob",
      name: "ro",
      readOnly: true,
    });
  });

  it("GET は通り、POST / PUT / DELETE は 403", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, alice.id, { readOnly: true });

    expect((await send(app, token, "GET", "/api/sync/stamps")).status).toBe(200);

    for (const [method, path] of [
      ["POST", "/api/domains"],
      ["PUT", "/api/domains/1"],
      ["DELETE", "/api/domains/1"],
    ]) {
      const res = await send(app, token, method, path);
      expect(res.status).toBe(403);
      expect(await readJson(res)).toEqual(READ_ONLY_TOKEN);
    }
  });

  it("admin も付けたトークンは、削除済みの一覧を読めて、削除はできない", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, admin.id, { admin: true, readOnly: true });

    expect((await send(app, token, "GET", "/api/domains?deleted=only")).status).toBe(200);

    const res = await send(app, token, "DELETE", "/api/domains/1");
    expect(res.status).toBe(403);
    expect(await readJson(res)).toEqual(READ_ONLY_TOKEN);
  });
});

describe("管理者による他のユーザーの API トークンの管理", () => {
  type App = Awaited<ReturnType<typeof setup>>["app"];
  const sessionRequest = async (app: App, path: string, init: RequestInit = {}, user = admin) =>
    app.request(path, {
      ...init,
      headers: {
        Authorization: await getAuthHeader(user),
        "Content-Type": "application/json",
        ...init.headers,
      },
    });

  it("一覧は対象のユーザーのトークンだけを返す", async () => {
    const { app, db } = await setup();
    await createTestApiToken(db, bob.id, { name: "bob" });
    await createTestApiToken(db, alice.id, { name: "alice" });

    const res = await sessionRequest(app, `/api/users/${bob.id}/api-tokens`);
    expect(res.status).toBe(200);
    const names = (await readJson<{ name: string }[]>(res)).map((token) => token.name);
    expect(names).toEqual(["bob"]);
  });

  it("発行したトークンは対象のユーザーとして認証され、所有者付きで通知する", async () => {
    const { app, notifications } = await setup();

    const res = await sessionRequest(app, `/api/users/${bob.id}/api-tokens`, {
      method: "POST",
      body: JSON.stringify({ name: "CLI", expiresInDays: 30 }),
    });
    expect(res.status).toBe(201);
    const created = await readJson<CreateApiTokenResponse>(res);

    const check = await app.request("/api/auth/check", { headers: bearer(created.token) });
    expect(await readJson(check)).toEqual(bob);
    expect(notifications.events).toContainEqual({
      kind: "apiToken.created",
      actor: "admin",
      owner: "bob",
      name: "CLI",
    });
  });

  it("管理者のトークンを発行しても、そのトークンは管理者用の操作に使えない", async () => {
    const { app, db } = await setup();
    await seedUsers(db, [{ id: 4, username: "admin2", isAdmin: true }]);

    const res = await sessionRequest(app, "/api/users/4/api-tokens", {
      method: "POST",
      body: JSON.stringify({ name: "CLI", expiresInDays: 30 }),
    });
    const created = await readJson<CreateApiTokenResponse>(res);
    const check = await app.request("/api/auth/check", { headers: bearer(created.token) });
    expect(await readJson(check)).toEqual({ id: 4, username: "admin2", isAdmin: false });
  });

  it("削除したトークンは使えなくなり、所有者付きで通知する", async () => {
    const { app, db, notifications } = await setup();
    const token = await createTestApiToken(db, bob.id, { name: "CLI" });
    const [row] = await db.query.apiTokens.findMany();

    const res = await sessionRequest(app, `/api/users/${bob.id}/api-tokens/${row.id}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(200);
    const check = await app.request("/api/auth/check", { headers: bearer(token) });
    expect(check.status).toBe(401);
    expect(notifications.events).toContainEqual({
      kind: "apiToken.revoked",
      actor: "admin",
      owner: "bob",
      name: "CLI",
    });
  });

  it("別のユーザーの ID を指定したトークンの削除は 404 にし、トークンを残す", async () => {
    const { app, db } = await setup();
    const token = await createTestApiToken(db, bob.id);
    const [row] = await db.query.apiTokens.findMany();

    const res = await sessionRequest(app, `/api/users/${alice.id}/api-tokens/${row.id}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(404);
    const check = await app.request("/api/auth/check", { headers: bearer(token) });
    expect(check.status).toBe(200);
  });

  it("存在しないユーザーは 404", async () => {
    const { app } = await setup();
    expect((await sessionRequest(app, "/api/users/999/api-tokens")).status).toBe(404);
    const create = await sessionRequest(app, "/api/users/999/api-tokens", {
      method: "POST",
      body: JSON.stringify({ name: "CLI", expiresInDays: 30 }),
    });
    expect(create.status).toBe(404);
  });

  it("管理者が自分のトークンを発行・削除しても、所有者を通知に含めず、削除は通知しない", async () => {
    const { app, db, notifications } = await setup();

    const res = await sessionRequest(app, `/api/users/${admin.id}/api-tokens`, {
      method: "POST",
      body: JSON.stringify({ name: "CLI", expiresInDays: 30 }),
    });
    expect(res.status).toBe(201);
    const created = await readJson<CreateApiTokenResponse>(res);
    const revoke = await sessionRequest(app, `/api/users/${admin.id}/api-tokens/${created.id}`, {
      method: "DELETE",
    });
    expect(revoke.status).toBe(200);

    expect(notifications.events).toEqual([
      { kind: "apiToken.created", actor: "admin", name: "CLI" },
    ]);
    expect(await db.query.apiTokens.findMany()).toEqual([]);
  });

  describe("所有者の確認と書き込みの間の競合", () => {
    type Context = Awaited<ReturnType<typeof setup>>;

    /** 次の insert / delete の直前に SQL を実行し、確認の後に別の管理者が操作した競合を再現する */
    function runBeforeNext(context: Context, method: "insert" | "delete", statement: string) {
      const { db, sqlite } = context;
      const original = db[method].bind(db);
      vi.spyOn(db, method).mockImplementationOnce(((...args: Parameters<typeof original>) => {
        sqlite.prepare(statement).run();
        return original(...(args as [never]));
      }) as never);
    }
    const deleteBob = `DELETE FROM users WHERE id = ${bob.id}`;
    const demoteAdmin = `UPDATE users SET is_admin = 0 WHERE id = ${admin.id}`;

    const issue = (context: Context) =>
      sessionRequest(context.app, `/api/users/${bob.id}/api-tokens`, {
        method: "POST",
        body: JSON.stringify({ name: "CLI", expiresInDays: 30 }),
      });
    const revoke = async (context: Context) => {
      await createTestApiToken(context.db, bob.id, { name: "CLI" });
      const [row] = await context.db.query.apiTokens.findMany();
      return () =>
        sessionRequest(context.app, `/api/users/${bob.id}/api-tokens/${row.id}`, {
          method: "DELETE",
        });
    };

    it("発行の前に所有者が削除されていたら 404", async () => {
      const context = await setup();
      runBeforeNext(context, "insert", deleteBob);

      const res = await issue(context);
      expect(res.status).toBe(404);
      expect(await readJson(res)).toEqual({ error: "ユーザーが見つかりません" });
      expect(await context.db.query.apiTokens.findMany()).toEqual([]);
      expect(context.notifications.events).toEqual([]);
    });

    it("発行の前に操作者が管理者から外されていたら 403 にし、発行しない", async () => {
      const context = await setup();
      runBeforeNext(context, "insert", demoteAdmin);

      const res = await issue(context);
      expect(res.status).toBe(403);
      expect(await readJson(res)).toEqual(ADMIN_REQUIRED);
      expect(await context.db.query.apiTokens.findMany()).toEqual([]);
      expect(context.notifications.events).toEqual([]);
    });

    it("削除の前に所有者が削除されていたら 404", async () => {
      const context = await setup();
      const request = await revoke(context);
      runBeforeNext(context, "delete", deleteBob);

      const res = await request();
      expect(res.status).toBe(404);
      expect(await readJson(res)).toEqual({ error: "ユーザーが見つかりません" });
      expect(context.notifications.events).toEqual([]);
    });

    it("削除の前に操作者が管理者から外されていたら 403 にし、トークンを残す", async () => {
      const context = await setup();
      const request = await revoke(context);
      runBeforeNext(context, "delete", demoteAdmin);

      const res = await request();
      expect(res.status).toBe(403);
      expect(await readJson(res)).toEqual(ADMIN_REQUIRED);
      expect(await context.db.query.apiTokens.findMany()).toHaveLength(1);
      expect(context.notifications.events).toEqual([]);
    });
  });

  it("管理者以外と API トークンは 403", async () => {
    const { app, db } = await setup();
    const member = await sessionRequest(app, `/api/users/${bob.id}/api-tokens`, {}, alice);
    expect(member.status).toBe(403);

    const adminToken = await createTestApiToken(db, admin.id);
    const viaToken = await app.request(`/api/users/${bob.id}/api-tokens`, {
      method: "POST",
      headers: { ...bearer(adminToken), "Content-Type": "application/json" },
      body: JSON.stringify({ name: "CLI", expiresInDays: 30 }),
    });
    expect(viaToken.status).toBe(403);
    expect(await db.query.apiTokens.findMany()).toHaveLength(1);
  });
});
