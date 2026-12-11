import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { users } from "../../db/schema";
import { hashPassword, verifyPassword } from "../../lib/crypto";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { MEMBER } from "../../test/seed";
import { users as usersRouter } from "./index";

const CURRENT = "currentPass123";

async function createApp() {
  const { app, db } = createTestApp({ routes: { "/api/users": usersRouter } });
  const passwordHash = await hashPassword(CURRENT);
  await db.insert(users).values([
    { id: 1, username: "member", passwordHash, isAdmin: false },
    { id: 2, username: "other", passwordHash, isAdmin: false },
    { id: 9, username: "admin1", passwordHash, isAdmin: true },
  ]);
  return { app, db };
}

const admin = { id: 9, username: "admin1", isAdmin: true };

async function changePassword(
  app: Awaited<ReturnType<typeof createApp>>["app"],
  targetId: number,
  actor: { id: number; username: string; isAdmin: boolean } | null,
  body: Record<string, unknown>,
) {
  return app.request(`/api/users/${targetId}/password`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...(actor ? { Authorization: await getAuthHeader(actor) } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function storedHash(db: Awaited<ReturnType<typeof createApp>>["db"], id: number) {
  const [row] = await db.select().from(users).where(eq(users.id, id));
  return row.passwordHash;
}

describe("PUT /api/users/:id/password", () => {
  it("未認証は 401", async () => {
    const { app } = await createApp();
    const res = await changePassword(app, 1, null, {
      currentPassword: CURRENT,
      newPassword: "newPassword123",
    });
    expect(res.status).toBe(401);
  });

  it("本人は現行パスワードを添えて変更できる", async () => {
    const { app, db } = await createApp();
    const res = await changePassword(app, 1, MEMBER, {
      currentPassword: CURRENT,
      newPassword: "newPassword123",
    });

    expect(res.status).toBe(200);
    expect(await verifyPassword("newPassword123", await storedHash(db, 1))).toBe(true);
    expect(await verifyPassword(CURRENT, await storedHash(db, 1))).toBe(false);
  });

  it("本人でも現行パスワードが誤っていれば 403 で変更されない", async () => {
    const { app, db } = await createApp();
    const res = await changePassword(app, 1, MEMBER, {
      currentPassword: "wrongCurrent",
      newPassword: "newPassword123",
    });

    expect(res.status).toBe(403);
    expect(await verifyPassword(CURRENT, await storedHash(db, 1))).toBe(true);
  });

  it("本人が現行パスワードを省略すると 400", async () => {
    const { app } = await createApp();
    const res = await changePassword(app, 1, MEMBER, { newPassword: "newPassword123" });
    expect(res.status).toBe(400);
  });

  it("他人のパスワードは一般ユーザーには変更できない (403)", async () => {
    const { app, db } = await createApp();
    const res = await changePassword(app, 2, MEMBER, {
      currentPassword: CURRENT,
      newPassword: "newPassword123",
    });

    expect(res.status).toBe(403);
    expect(await verifyPassword(CURRENT, await storedHash(db, 2))).toBe(true);
  });

  it("管理者は現行パスワードなしで他人のパスワードを変更できる", async () => {
    const { app, db } = await createApp();
    const res = await changePassword(app, 1, admin, { newPassword: "resetByAdmin123" });

    expect(res.status).toBe(200);
    expect(await verifyPassword("resetByAdmin123", await storedHash(db, 1))).toBe(true);
  });

  it("管理者が自分のパスワードを変える場合は現行パスワードが必要", async () => {
    const { app, db } = await createApp();

    const withoutCurrent = await changePassword(app, 9, admin, { newPassword: "adminNew12345" });
    expect(withoutCurrent.status).toBe(400);
    expect(await verifyPassword(CURRENT, await storedHash(db, 9))).toBe(true);

    const withCurrent = await changePassword(app, 9, admin, {
      currentPassword: CURRENT,
      newPassword: "adminNew12345",
    });
    expect(withCurrent.status).toBe(200);
    expect(await verifyPassword("adminNew12345", await storedHash(db, 9))).toBe(true);
  });

  it("短すぎる新パスワードは 400", async () => {
    const { app } = await createApp();
    const res = await changePassword(app, 1, MEMBER, {
      currentPassword: CURRENT,
      newPassword: "short",
    });
    expect(res.status).toBe(400);
  });

  it("存在しないユーザーは 404", async () => {
    const { app } = await createApp();
    const res = await changePassword(app, 999, admin, { newPassword: "newPassword123" });
    expect(res.status).toBe(404);
  });

  it("レスポンスにハッシュを含めない", async () => {
    const { app } = await createApp();
    const res = await changePassword(app, 1, MEMBER, {
      currentPassword: CURRENT,
      newPassword: "newPassword123",
    });
    const body = await readJson(res);
    expect(JSON.stringify(body)).not.toContain("$scrypt$");
    expect(body).not.toHaveProperty("passwordHash");
  });
});
