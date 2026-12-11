import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  domainCredentials,
  domainCredentialUsers,
  domainRoles,
  domains,
  users,
} from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { domains as domainsRouter } from "../domains";
import { credentials as credentialsRouter } from "./index";

const OTHER = { id: 3, username: "other", isAdmin: false };
const DELETED_AT = "2026-01-01T00:00:00.000Z";

async function setup() {
  const { app, db } = createTestApp({
    routes: { "/api/domains": domainsRouter, "/api/credentials": credentialsRouter },
  });
  await seedUsers(db, [MEMBER, ADMIN, OTHER]);
  await db.insert(domains).values([
    { id: 1, name: "対象" },
    { id: 2, name: "別ドメイン" },
    { id: 3, name: "削除済み", deleted: true, deletedAt: DELETED_AT },
  ]);
  await db.insert(domainRoles).values([
    { id: 1, domainId: 1, name: "管理者", sortOrder: 1 },
    { id: 2, domainId: 1, name: "一般", sortOrder: 0 },
    { id: 3, domainId: 1, name: "旧ロール", sortOrder: 2, deleted: true, deletedAt: DELETED_AT },
    { id: 4, domainId: 2, name: "管理者", sortOrder: 0 },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, body?: unknown, headers = member) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const create = (body: Record<string, unknown>, domainId = 1) =>
    send("POST", `/api/domains/${domainId}/credentials`, {
      username: "tester",
      password: "pass",
      ...body,
    });
  const list = async (domainId = 1, headers = member) =>
    readJson(await send("GET", `/api/domains/${domainId}/credentials`, undefined, headers));
  return { db, member, admin, send, create, list };
}

describe("POST /api/domains/:domainId/credentials", () => {
  it("ロールと使用者を含めて返し、パスワードの前後の空白を保持する", async () => {
    const { create } = await setup();
    const res = await create({ password: " p ", roleId: 1, userIds: [3, 1] });
    expect(res.status).toBe(201);
    expect(await readJson(res)).toMatchObject({
      domainId: 1,
      username: "tester",
      password: " p ",
      note: "",
      role: { id: 1, name: "管理者", deleted: false },
      users: [
        { id: 1, username: "member" },
        { id: 3, username: "other" },
      ],
    });
  });

  it.each([
    ["別ドメインのロール", { roleId: 4 }],
    ["削除済みのロール", { roleId: 3 }],
    ["存在しないユーザー", { userIds: [99] }],
  ])("%sは 400", async (_, body) => {
    const { create } = await setup();
    expect((await create(body)).status).toBe(400);
  });

  it("削除済みドメインには作成できない", async () => {
    const { create } = await setup();
    expect((await create({}, 3)).status).toBe(404);
  });
});

describe("GET /api/domains/:domainId/credentials", () => {
  it("ロールの並び順、ロールなしの順に返す", async () => {
    const { create, list } = await setup();
    await create({ username: "none" });
    await create({ username: "admin", roleId: 1 });
    await create({ username: "user", roleId: 2 });
    const body = await list();
    expect(body.map((c: { username: string }) => c.username)).toEqual(["user", "admin", "none"]);
  });

  it("削除済みドメインは管理者だけが読める", async () => {
    const { list, member, admin } = await setup();
    expect(await list(3, admin)).toEqual([]);
    expect(await list(3, member)).toMatchObject({ error: expect.any(String) });
  });
});

describe("PUT /api/credentials/:id", () => {
  it("項目と使用者を置き換える", async () => {
    const { create, send } = await setup();
    const { id } = await readJson(await create({ userIds: [1, 3] }));
    const res = await send("PUT", `/api/credentials/${id}`, {
      username: "tester2",
      password: "new",
      note: "期限 11/30",
      roleId: 2,
      userIds: [2],
    });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toMatchObject({
      username: "tester2",
      password: "new",
      note: "期限 11/30",
      role: { id: 2, name: "一般" },
      users: [{ id: 2, username: "admin1" }],
    });
  });

  it("ロールが削除された後も、同じロールのまま他の項目を更新できる", async () => {
    const { db, create, send, list } = await setup();
    const { id } = await readJson(await create({ roleId: 1 }));
    await db
      .update(domainRoles)
      .set({ deleted: true, deletedAt: DELETED_AT })
      .where(eq(domainRoles.id, 1));
    expect((await list())[0].role).toEqual({ id: 1, name: "管理者", deleted: true });
    const res = await send("PUT", `/api/credentials/${id}`, {
      username: "tester",
      password: "changed",
      roleId: 1,
    });
    expect(res.status).toBe(200);
  });

  it("別の削除済みロールには変更できない", async () => {
    const { create, send } = await setup();
    const { id } = await readJson(await create({ roleId: 1 }));
    const res = await send("PUT", `/api/credentials/${id}`, {
      username: "tester",
      password: "p",
      roleId: 3,
    });
    expect(res.status).toBe(400);
  });

  it("削除済みドメインのアカウントは更新できない", async () => {
    const { db, create, send } = await setup();
    const { id } = await readJson(await create({}));
    await db.update(domains).set({ deleted: true, deletedAt: DELETED_AT }).where(eq(domains.id, 1));
    const res = await send("PUT", `/api/credentials/${id}`, { username: "x", password: "p" });
    expect(res.status).toBe(404);
  });
});

describe("DELETE /api/credentials/:id", () => {
  it("アカウントと使用者の割り当てを削除する", async () => {
    const { db, create, send, list } = await setup();
    const { id } = await readJson(await create({ userIds: [1] }));
    expect((await send("DELETE", `/api/credentials/${id}`)).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await db.select().from(domainCredentialUsers)).toEqual([]);
    expect((await send("DELETE", `/api/credentials/${id}`)).status).toBe(404);
  });
});

it("ユーザーを削除すると割り当ても消える", async () => {
  const { db, create, list } = await setup();
  await create({ userIds: [1, 3] });
  await db.delete(users).where(eq(users.id, 3));
  expect((await list())[0].users).toEqual([{ id: 1, username: "member" }]);
});

describe("POST /api/credentials/bulk/delete", () => {
  it("一般ユーザーも、削除されていないドメインのアカウントを、使用者の割り当てごと削除する", async () => {
    const { db, send } = await setup();
    await db.insert(domainCredentials).values([
      { id: 1, domainId: 1, username: "a", password: "p" },
      { id: 2, domainId: 2, username: "b", password: "p" },
      { id: 3, domainId: 3, username: "c", password: "p" },
    ]);
    await db.insert(domainCredentialUsers).values({ credentialId: 1, userId: MEMBER.id });

    const res = await send("POST", "/api/credentials/bulk/delete", { ids: [2, 1, 3, 999] });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toEqual({ deletedIds: [1, 2] });
    expect(
      (await db.select({ id: domainCredentials.id }).from(domainCredentials)).map((r) => r.id),
    ).toEqual([3]);
    expect(await db.select().from(domainCredentialUsers)).toEqual([]);
  });
});
