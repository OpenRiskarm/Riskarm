import { decode, sign } from "hono/jwt";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { SafeUser } from "../../app";
import { settings, users } from "../../db/schema";
import { hashPassword } from "../../lib/crypto";
import { adminRequired, authRequired } from "../../middleware/auth";
import {
  createTestApp,
  type MockNotifications,
  readJson,
  TEST_JWT_SECRET,
} from "../../test/create-test-app";
import { auth } from "./index";

const JWT_SECRET = TEST_JWT_SECRET;

function createAuthTestApp() {
  const { app, db, sqlite, notifications } = createTestApp({
    routes: { "/api/auth": auth },
  });

  app.get("/api/admin-only", authRequired, adminRequired, (c) => {
    const user = c.get("user");
    return c.json({ message: "Welcome Admin", user });
  });

  return { app, db, sqlite, notifications: notifications as MockNotifications };
}

describe("Auth Endpoints", () => {
  it("POST /api/auth/login successfully logs in, returns token, and sends Discord notification", async () => {
    const { app, db, notifications } = createAuthTestApp();
    const passwordHash = await hashPassword("adminPass123");

    await db.insert(users).values({
      id: 1,
      username: "adminUser",
      passwordHash,
      isAdmin: true,
    });

    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "adminUser",
        password: "adminPass123",
      }),
    });

    expect(res.status).toBe(200);
    const data = (await readJson(res)) as { token: string; user: SafeUser };
    expect(data.token).toBeDefined();
    expect(data.user).toEqual({
      id: 1,
      username: "adminUser",
      isAdmin: true,
    });

    expect(notifications.events).toContainEqual({
      kind: "auth.login.succeeded",
      actor: "adminUser",
    });
  });

  it("トークンの有効期間はシステム設定の日数に従い、設定行が無ければ 7 日", async () => {
    const { app, db } = createAuthTestApp();
    await db.insert(users).values({
      id: 1,
      username: "adminUser",
      passwordHash: await hashPassword("adminPass123"),
      isAdmin: true,
    });
    const loginTtlSeconds = async () => {
      const res = await app.request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "adminUser", password: "adminPass123" }),
      });
      const { token } = (await readJson(res)) as { token: string };
      const { payload } = decode(token);
      return (payload.exp as number) - Math.floor(Date.now() / 1000);
    };

    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    expect(await loginTtlSeconds()).toBe(7 * 86400);
    await db.insert(settings).values({ id: 1, sessionTtlDays: 30 });
    expect(await loginTtlSeconds()).toBe(30 * 86400);
  });

  it("POST /api/auth/login works for regular user (isAdmin: false)", async () => {
    const { app, db } = createAuthTestApp();
    const passwordHash = await hashPassword("regularPass");

    await db.insert(users).values({
      id: 2,
      username: "regularUser",
      passwordHash,
      isAdmin: false,
    });

    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "regularUser",
        password: "regularPass",
      }),
    });

    expect(res.status).toBe(200);
    const data = (await readJson(res)) as { user: SafeUser };
    expect(data.user.isAdmin).toBe(false);
  });

  it("POST /api/auth/login sends sanitized failure notification on invalid credentials", async () => {
    const { app, db, notifications } = createAuthTestApp();
    const passwordHash = await hashPassword("correctPassword");

    await db.insert(users).values({
      id: 1,
      username: "testUser",
      passwordHash,
      isAdmin: false,
    });

    const wrongPassRes = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "testUser",
        password: "wrongPassword",
      }),
    });
    expect(wrongPassRes.status).toBe(401);
    expect(notifications.events).toContainEqual({
      kind: "auth.login.failed",
      attemptedUsername: "testUser",
    });

    // メンション爆撃対策のサニタイズ確認
    await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "@everyone<admin>",
        password: "any",
      }),
    });
    // エスケープはアダプタの責務。ポートには入力がそのまま渡る
    expect(notifications.events).toContainEqual({
      kind: "auth.login.failed",
      attemptedUsername: "@everyone<admin>",
    });
  });

  it("POST /api/auth/login validates input schemas including max length", async () => {
    const { app } = createAuthTestApp();

    const resEmpty = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "", password: "" }),
    });
    expect(resEmpty.status).toBe(400);

    const resTooLong = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "a".repeat(101),
        password: "b".repeat(129),
      }),
    });
    expect(resTooLong.status).toBe(400);
  });

  it("GET /api/auth/check succeeds with valid token, fails without or with expired/deleted token", async () => {
    const { app, db } = createAuthTestApp();
    const passwordHash = await hashPassword("mySecret");

    await db.insert(users).values({
      id: 5,
      username: "activeUser",
      passwordHash,
      isAdmin: false,
    });

    const loginRes = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "activeUser",
        password: "mySecret",
      }),
    });
    const loginData = (await readJson(loginRes)) as { token: string };

    const checkRes = await app.request("/api/auth/check", {
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    expect(checkRes.status).toBe(200);
    const checkData = await readJson(checkRes);
    expect(checkData).toEqual({
      id: 5,
      username: "activeUser",
      isAdmin: false,
    });

    const expiredToken = await sign(
      { id: 5, username: "activeUser", isAdmin: false, exp: Math.floor(Date.now() / 1000) - 3600 },
      JWT_SECRET,
      "HS256",
    );
    const expiredRes = await app.request("/api/auth/check", {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    expect(expiredRes.status).toBe(401);

    const deletedUserToken = await sign(
      { id: 999, username: "ghost", isAdmin: false, exp: Math.floor(Date.now() / 1000) + 3600 },
      JWT_SECRET,
      "HS256",
    );
    const deletedRes = await app.request("/api/auth/check", {
      headers: { Authorization: `Bearer ${deletedUserToken}` },
    });
    expect(deletedRes.status).toBe(401);
  });

  it("POST /api/auth/logout requires authentication and sends notification", async () => {
    const { app, db, notifications } = createAuthTestApp();
    const passwordHash = await hashPassword("logoutPass");

    await db.insert(users).values({
      id: 8,
      username: "logoutUser",
      passwordHash,
      isAdmin: false,
    });

    const unauthRes = await app.request("/api/auth/logout", { method: "POST" });
    expect(unauthRes.status).toBe(401);

    const loginData = (await (
      await app.request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "logoutUser", password: "logoutPass" }),
      })
    ).json()) as { token: string };

    const authLogoutRes = await app.request("/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    expect(authLogoutRes.status).toBe(204);

    expect(notifications.events).toContainEqual({
      kind: "auth.logout",
      actor: "logoutUser",
    });
  });

  it("adminRequired middleware correctly guards admin routes and does not expose passwordHash", async () => {
    const { app, db } = createAuthTestApp();
    const hash = await hashPassword("pass");

    await db.insert(users).values([
      { id: 10, username: "admin", passwordHash: hash, isAdmin: true },
      { id: 11, username: "regular", passwordHash: hash, isAdmin: false },
    ]);

    const adminLogin = (await (
      await app.request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "admin", password: "pass" }),
      })
    ).json()) as { token: string };

    const regularLogin = (await (
      await app.request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "regular", password: "pass" }),
      })
    ).json()) as { token: string };

    // passwordHash が context から除外されていることも確かめる
    const adminAccess = await app.request("/api/admin-only", {
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    });
    expect(adminAccess.status).toBe(200);
    const adminData = (await readJson(adminAccess)) as { user: Record<string, unknown> };
    expect(adminData.user.passwordHash).toBeUndefined();

    const regularAccess = await app.request("/api/admin-only", {
      headers: { Authorization: `Bearer ${regularLogin.token}` },
    });
    expect(regularAccess.status).toBe(403);

    const unauthAccess = await app.request("/api/admin-only");
    expect(unauthAccess.status).toBe(401);
  });
});

describe("必須シークレット未設定時の扱い (Phase 1-2)", () => {
  function createAppWithoutJwtSecret() {
    const { app, db } = createTestApp({
      routes: { "/api/auth": auth },
      env: { JWT_SECRET: "" },
    });
    app.get("/api/protected", authRequired, (c) => c.json({ ok: true }));
    return { app, db };
  }

  it("ログインは 500 を返し、原因の変数名をログへ出す（握りつぶさない）", async () => {
    const { app, db } = createAppWithoutJwtSecret();
    await db.insert(users).values({
      id: 1,
      username: "someone",
      passwordHash: await hashPassword("password123"),
      isAdmin: false,
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "someone", password: "password123" }),
    });

    expect(res.status).toBe(500);
    expect((await readJson(res)).error).toContain("JWT_SECRET");
    expect(errorSpy).toHaveBeenCalledWith(
      "[login] 設定エラー:",
      expect.stringContaining("JWT_SECRET"),
    );

    errorSpy.mockRestore();
  });

  it("認証必須ルートは 500 を返し、原因の変数名をログへ出す", async () => {
    const { app } = createAppWithoutJwtSecret();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await app.request("/api/protected", {
      headers: { Authorization: "Bearer dummy-token" },
    });

    expect(res.status).toBe(500);
    expect((await readJson(res)).error).toContain("JWT_SECRET");
    expect(errorSpy).toHaveBeenCalledWith(
      "[auth] 設定エラー:",
      expect.stringContaining("JWT_SECRET"),
    );

    errorSpy.mockRestore();
  });
});
