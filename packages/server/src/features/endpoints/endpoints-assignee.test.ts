import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains, endpoints, perspectives, testItems } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { domains as domainsRouter } from "../domains";
import { users as usersRouter } from "../users";
import { endpoints as endpointsRouter } from "./index";

const DELETED_AT = "2026-01-01T00:00:00.000Z";

async function setup() {
  const { app, db } = createTestApp({
    routes: {
      "/api/domains": domainsRouter,
      "/api/endpoints": endpointsRouter,
      "/api/users": usersRouter,
    },
  });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domains).values({ id: 1, name: "対象", url: "https://example.com" });
  await db.insert(endpoints).values([
    { id: 1, domainId: 1, method: "GET", path: "/a" },
    { id: 2, domainId: 1, method: "GET", path: "/b" },
    { id: 3, domainId: 1, method: "GET", path: "/c", deleted: true, deletedAt: DELETED_AT },
  ]);
  await db.insert(perspectives).values([
    { id: 1, title: "XSS", sortOrder: 1 },
    { id: 2, title: "SQLi", sortOrder: 2 },
    { id: 3, title: "CSRF", sortOrder: 3 },
  ]);
  await db.insert(testItems).values([
    { id: 1, domainId: 1, endpointId: 1, perspectiveId: 1 },
    { id: 2, domainId: 1, endpointId: 1, perspectiveId: 2, assigneeUserId: MEMBER.id },
    { id: 3, domainId: 1, endpointId: 2, perspectiveId: 1 },
    {
      id: 4,
      domainId: 1,
      endpointId: 1,
      perspectiveId: 3,
      deleted: true,
      deletedAt: DELETED_AT,
    },
    { id: 5, domainId: 1, endpointId: 3, perspectiveId: 1 },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const assignees = async () =>
    Object.fromEntries(
      (
        await db
          .select({ id: testItems.id, assigneeUserId: testItems.assigneeUserId })
          .from(testItems)
      ).map((row) => [row.id, row.assigneeUserId]),
    );
  return { app, db, member, admin, send, assignees };
}

describe("エンドポイントの担当者", () => {
  it("作成・更新で担当者を設定・解除でき、一覧と詳細に返す", async () => {
    const { app, member, send } = await setup();
    const created = await send("POST", "/api/domains/1/endpoints", member, {
      method: "GET",
      path: "/new",
      assigneeUserId: ADMIN.id,
    });
    expect(created.status).toBe(201);
    const { id } = await readJson(created);

    const list = await readJson(await app.request("/api/domains/1/endpoints", { headers: member }));
    expect(list.items.find((item: { id: number }) => item.id === id).assigneeUserId).toBe(ADMIN.id);

    const cleared = await send("PUT", `/api/endpoints/${id}`, member, {
      assigneeUserId: null,
      version: 1,
    });
    expect(await readJson(cleared)).toMatchObject({ assigneeUserId: null, version: 2 });
  });

  it("一覧は担当者の ID・未割当・名前の部分一致を条件にできる", async () => {
    const { app, db, member } = await setup();
    await db.update(endpoints).set({ assigneeUserId: ADMIN.id }).where(eq(endpoints.id, 1));
    const ids = async (query: string) =>
      (
        await readJson(await app.request(`/api/domains/1/endpoints?${query}`, { headers: member }))
      ).items.map((item: { id: number }) => item.id);
    expect(await ids(`assigneeUserId=${ADMIN.id}`)).toEqual([1]);
    expect(await ids("assigneeUserId=none")).toEqual([2]);
    expect(await ids("assignee=ADMIN")).toEqual([1]);
    expect(await ids("assignee=member")).toEqual([]);
  });

  it("存在しないユーザーは作成も更新も 400", async () => {
    const { member, send } = await setup();
    const created = await send("POST", "/api/domains/1/endpoints", member, {
      method: "GET",
      path: "/new",
      assigneeUserId: 999,
    });
    expect(created.status).toBe(400);
    const updated = await send("PUT", "/api/endpoints/1", member, {
      assigneeUserId: 999,
      version: 1,
    });
    expect(updated.status).toBe(400);
  });

  it("診断項目へ反映すると、そのエンドポイントの有効な診断項目の担当者だけを変える", async () => {
    const { member, send, assignees } = await setup();
    const res = await send("PUT", "/api/endpoints/1", member, {
      assigneeUserId: ADMIN.id,
      applyAssigneeToTestItems: true,
      version: 1,
    });
    expect(res.status).toBe(200);
    expect(await assignees()).toEqual({ 1: ADMIN.id, 2: ADMIN.id, 3: null, 4: null, 5: null });
    // 元に戻すための変更前の担当者
    expect((await readJson(res)).changedTestItems).toEqual([
      { id: 1, assigneeUserId: null },
      { id: 2, assigneeUserId: MEMBER.id },
    ]);
  });

  it("既に同じ担当者の診断項目は変えず、変えた項目に含めない", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/endpoints/1", member, {
      assigneeUserId: MEMBER.id,
      applyAssigneeToTestItems: true,
      version: 1,
    });
    expect((await readJson(res)).changedTestItems).toEqual([{ id: 1, assigneeUserId: null }]);
  });

  it("未割当を診断項目へ反映すると、担当者を外す", async () => {
    const { member, send, assignees } = await setup();
    const res = await send("PUT", "/api/endpoints/1", member, {
      assigneeUserId: null,
      applyAssigneeToTestItems: true,
      version: 1,
    });
    expect(res.status).toBe(200);
    expect((await assignees())[2]).toBeNull();
  });

  it("存在しないユーザーを診断項目へ反映すると 400 で、何も変えない", async () => {
    const { member, send, assignees } = await setup();
    const before = await assignees();
    const res = await send("PUT", "/api/endpoints/1", member, {
      assigneeUserId: 999,
      applyAssigneeToTestItems: true,
      version: 1,
    });
    expect(res.status).toBe(400);
    expect(await assignees()).toEqual(before);
  });

  it("反映しないときは診断項目の担当者を変えない", async () => {
    const { member, send, assignees } = await setup();
    const before = await assignees();
    await send("PUT", "/api/endpoints/1", member, { assigneeUserId: ADMIN.id, version: 1 });
    await send("PUT", "/api/endpoints/1", member, {
      assigneeUserId: null,
      applyAssigneeToTestItems: false,
      version: 2,
    });
    expect(await assignees()).toEqual(before);
  });

  it("version が一致しないときは診断項目も変えない", async () => {
    const { member, send, assignees } = await setup();
    const before = await assignees();
    const res = await send("PUT", "/api/endpoints/1", member, {
      assigneeUserId: ADMIN.id,
      applyAssigneeToTestItems: true,
      version: 5,
    });
    expect(res.status).toBe(409);
    expect(await assignees()).toEqual(before);
  });

  it("管理者が削除済みのエンドポイントを更新しても、診断項目は変えない", async () => {
    const { admin, send, assignees } = await setup();
    const res = await send("PUT", "/api/endpoints/3", admin, {
      assigneeUserId: ADMIN.id,
      applyAssigneeToTestItems: true,
      version: 1,
    });
    expect(res.status).toBe(200);
    expect((await assignees())[5]).toBeNull();
    expect((await readJson(res)).changedTestItems).toEqual([]);
  });

  it("担当者を指定せずに診断項目への反映だけを指定すると 400", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/endpoints/1", member, {
      applyAssigneeToTestItems: true,
      version: 1,
    });
    expect(res.status).toBe(400);
  });

  it("ユーザーを削除すると、エンドポイントの担当者を外す", async () => {
    const { db, admin, send } = await setup();
    await db.update(endpoints).set({ assigneeUserId: MEMBER.id }).where(eq(endpoints.id, 1));
    expect((await send("DELETE", `/api/users/${MEMBER.id}`, admin)).status).toBe(200);
    const [row] = await db.select().from(endpoints).where(eq(endpoints.id, 1));
    expect(row.assigneeUserId).toBeNull();
  });
});
