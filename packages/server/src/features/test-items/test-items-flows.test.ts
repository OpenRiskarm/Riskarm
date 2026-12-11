import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains, endpoints, flows, perspectives, testItems } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { domains as domainsRouter } from "../domains";
import { findings as findingsRouter } from "../findings";
import { users as usersRouter } from "../users";
import { testItems as testItemsRouter } from "./index";

const DELETED_AT = "2026-01-01T00:00:00.000Z";

/** 遷移フローの診断項目。エンドポイントの項目は 1 件だけ置き、並びと検索の混ざり方を見る */
async function setup() {
  const { app, db } = createTestApp({
    routes: {
      "/api/domains": domainsRouter,
      "/api/findings": findingsRouter,
      "/api/test-items": testItemsRouter,
      "/api/users": usersRouter,
    },
  });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domains).values([
    { id: 1, name: "対象" },
    { id: 2, name: "別ドメイン" },
  ]);
  await db.insert(endpoints).values({ id: 1, domainId: 1, method: "GET", path: "/cart" });
  await db.insert(flows).values([
    { id: 1, domainId: 1, name: "購入" },
    { id: 2, domainId: 1, name: "パスワード再設定" },
    { id: 3, domainId: 1, name: "退会", deleted: true, deletedAt: DELETED_AT },
    { id: 4, domainId: 2, name: "別ドメインのフロー" },
  ]);
  await db.insert(perspectives).values([
    { id: 1, title: "XSS", sortOrder: 1 },
    { id: 2, title: "手順飛ばし", target: "FLOW", sortOrder: 2 },
    { id: 3, title: "リプレイ", target: "FLOW", sortOrder: 3 },
  ]);
  await db.insert(testItems).values([
    { id: 1, domainId: 1, endpointId: 1, perspectiveId: 1, assigneeUserId: MEMBER.id },
    {
      id: 2,
      domainId: 1,
      flowId: 1,
      perspectiveId: 2,
      result: "VULNERABLE",
      note: "メモ",
      assigneeUserId: MEMBER.id,
    },
    { id: 3, domainId: 1, flowId: 3, perspectiveId: 2, assigneeUserId: MEMBER.id },
    { id: 4, domainId: 1, flowId: 2, perspectiveId: 3, deleted: true, deletedAt: DELETED_AT },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const get = async (path: string, headers = member) =>
    readJson(await app.request(path, { headers }));
  return { db, member, admin, send, get };
}

const ids = (body: { items: { id: number }[] }) => body.items.map((item) => item.id);

describe("遷移フローの診断項目の作成", () => {
  it("遷移フロー対象の診断観点で作り、作成済み・削除済みの組は skipped で返す", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/test-items/expand", member, {
      flowIds: [1, 2],
      perspectiveIds: [2, 3],
    });
    expect(res.status).toBe(201);
    const body = await readJson(res);
    expect(body.created.map((cell: unknown[]) => cell.slice(1, 3))).toEqual([
      [1, 3],
      [2, 2],
    ]);
    expect(body.skipped).toEqual([
      { flowId: 1, perspectiveId: 2, reason: "exists" },
      { flowId: 2, perspectiveId: 3, reason: "deleted" },
    ]);
  });

  it.each([
    ["エンドポイント対象の診断観点", { flowIds: [1], perspectiveIds: [1] }],
    ["削除済みの遷移フロー", { flowIds: [3], perspectiveIds: [2] }],
    ["ほかのドメインの遷移フロー", { flowIds: [4], perspectiveIds: [2] }],
    ["エンドポイントと遷移フローの両方", { endpointIds: [1], flowIds: [1], perspectiveIds: [2] }],
    ["対象の無い要求", { perspectiveIds: [2] }],
  ])("%s は 400 で何も作らない", async (_, body) => {
    const { db, member, send } = await setup();
    const res = await send("POST", "/api/domains/1/test-items/expand", member, body);
    expect(res.status).toBe(400);
    expect(await db.$count(testItems)).toBe(4);
  });
});

describe("遷移フローのマトリクス", () => {
  it("有効な遷移フローを行に、その項目で使う診断観点を列にして、エンドポイントの格子と分けて返す", async () => {
    const { get } = await setup();
    expect(await get("/api/domains/1/test-items/matrix")).toEqual({
      endpoints: [{ id: 1, method: "GET", origin: "", path: "/cart" }],
      perspectives: [{ id: 1, title: "XSS", category: "", sortOrder: 1 }],
      cells: [[1, 1, 1, "NOT_STARTED", "UNDETERMINED", MEMBER.id]],
      flows: [
        { id: 1, name: "購入" },
        { id: 2, name: "パスワード再設定" },
      ],
      flowPerspectives: [{ id: 2, title: "手順飛ばし", category: "", sortOrder: 2 }],
      flowCells: [[2, 1, 2, "NOT_STARTED", "VULNERABLE", MEMBER.id]],
    });
  });
});

describe("遷移フローの診断項目の詳細と更新", () => {
  it("詳細は遷移フローを返し、エンドポイントは null", async () => {
    const { get } = await setup();
    expect(await get("/api/test-items/2")).toMatchObject({
      endpointId: null,
      flowId: 1,
      endpoint: null,
      flow: { id: 1, name: "購入", deleted: false },
      note: "メモ",
    });
  });

  it("削除済みの遷移フローの項目は一般ユーザーには 404 で、更新もできない", async () => {
    const { admin, member, send } = await setup();
    expect((await send("GET", "/api/test-items/3", member)).status).toBe(404);
    expect((await send("PATCH", "/api/test-items/3", member, { result: "PASSED" })).status).toBe(
      404,
    );
    expect(await readJson(await send("GET", "/api/test-items/3", admin))).toMatchObject({
      flow: { id: 3, deleted: true },
    });
  });

  it("更新は遷移フローの項目にも効き、一括変更は削除済みの遷移フローの項目を除く", async () => {
    const { db, member, send } = await setup();
    const res = await send("PATCH", "/api/test-items/2", member, { note: "更新", version: 1 });
    expect(await readJson(res)).toMatchObject({ note: "更新", version: 2 });

    const bulk = await send("PUT", "/api/domains/1/test-items/bulk", member, {
      testItemIds: [1, 2, 3],
      progress: "COMPLETED",
    });
    expect(await readJson(bulk)).toEqual({ updatedIds: [1, 2] });
    const [hidden] = await db.select().from(testItems).where(eq(testItems.id, 3));
    expect(hidden.progress).toBe("NOT_STARTED");
  });
});

describe("遷移フローの診断項目の一覧", () => {
  it("遷移フローの名前を返し、削除済みの遷移フローの項目は削除済みの一覧にだけ出す", async () => {
    const { admin, get } = await setup();
    const body = await get("/api/domains/1/test-items");
    expect(ids(body)).toEqual([1, 2]);
    expect(body.items[1]).toMatchObject({ endpoint: null, flow: { name: "購入" } });
    expect(ids(await get("/api/domains/1/test-items?deleted=only", admin))).toEqual([4]);
    expect(ids(await get(`/api/users/${MEMBER.id}/test-items?sort=endpoint`))).toEqual([1, 2]);
  });

  it("対象の並びではエンドポイントの後に遷移フローを並べる", async () => {
    const { db, get } = await setup();
    await db.insert(testItems).values({ id: 5, domainId: 1, flowId: 2, perspectiveId: 2 });
    expect(ids(await get("/api/domains/1/test-items?sort=endpoint"))).toEqual([1, 5, 2]);
    expect(ids(await get("/api/domains/1/test-items?sort=endpoint&order=desc"))).toEqual([2, 5, 1]);
  });

  it("q と担当診断項目の対象の検索は遷移フローの名前にも一致し、flowId と target で対象を指定できる", async () => {
    const { get } = await setup();
    expect(ids(await get(`/api/domains/1/test-items?q=${encodeURIComponent("購入")}`))).toEqual([
      2,
    ]);
    expect(ids(await get("/api/domains/1/test-items?flowId=1"))).toEqual([2]);
    expect(ids(await get("/api/domains/1/test-items?target=FLOW"))).toEqual([2]);
    expect(ids(await get("/api/domains/1/test-items?target=ENDPOINT"))).toEqual([1]);
    expect(
      ids(await get(`/api/users/${MEMBER.id}/test-items?endpoint=${encodeURIComponent("購")}`)),
    ).toEqual([2]);
    expect(ids(await get(`/api/users/${MEMBER.id}/test-items?endpoint=cart`))).toEqual([1]);
  });
});
