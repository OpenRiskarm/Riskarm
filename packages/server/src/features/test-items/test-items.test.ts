import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  domains,
  endpoints,
  findingLocations,
  findings,
  findingTestItems,
  flows,
  perspectives,
  testItems,
} from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { explainQueryPlan } from "../../test/test-db";
import { domains as domainsRouter } from "../domains";
import { users as usersRouter } from "../users";
import { testItems as testItemsRouter } from "./index";

const OTHER = { id: 3, username: "other", isAdmin: false };
const DELETED_AT = "2026-01-01T00:00:00.000Z";

async function setup() {
  const { app, db, sqlite } = createTestApp({
    routes: {
      "/api/domains": domainsRouter,
      "/api/test-items": testItemsRouter,
      "/api/users": usersRouter,
    },
  });
  await seedUsers(db, [MEMBER, ADMIN, OTHER]);
  await db.insert(domains).values([
    { id: 1, name: "対象" },
    { id: 2, name: "別ドメイン" },
    { id: 3, name: "削除済み", deleted: true, deletedAt: DELETED_AT },
  ]);
  await db.insert(endpoints).values([
    { id: 1, domainId: 1, method: "POST", path: "/login" },
    { id: 2, domainId: 1, method: "GET", path: "/users/{id}" },
    { id: 3, domainId: 1, method: "DELETE", path: "/users/{id}" },
    { id: 4, domainId: 1, method: "GET", path: "/old", deleted: true, deletedAt: DELETED_AT },
    { id: 5, domainId: 2, method: "GET", path: "/" },
  ]);
  await db.insert(perspectives).values([
    { id: 1, title: "XSS", category: "入力値検証", appliesToMethods: ["GET"], sortOrder: 1 },
    { id: 2, title: "SQLi", category: "入力値検証", appliesToMethods: [], sortOrder: 2 },
    {
      id: 3,
      title: "CSRF",
      category: "セッション",
      appliesToMethods: ["POST", "DELETE"],
      sortOrder: 3,
    },
    { id: 4, title: "旧診断観点", deleted: true, deletedAt: DELETED_AT, sortOrder: 4 },
    { id: 5, title: "別ドメイン固有", domainId: 2, sortOrder: 5 },
    { id: 6, title: "対象固有", domainId: 1, sortOrder: 6 },
  ]);
  await db.insert(testItems).values([
    { id: 1, domainId: 1, endpointId: 1, perspectiveId: 2, note: "メモ" },
    {
      id: 2,
      domainId: 1,
      endpointId: 2,
      perspectiveId: 2,
      progress: "WIP",
      result: "SUSPICIOUS",
      assigneeUserId: MEMBER.id,
    },
    { id: 3, domainId: 1, endpointId: 4, perspectiveId: 2 },
    { id: 4, domainId: 2, endpointId: 5, perspectiveId: 2, assigneeUserId: MEMBER.id },
    { id: 5, domainId: 1, endpointId: 3, perspectiveId: 3, deleted: true, deletedAt: DELETED_AT },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const other = { Authorization: await getAuthHeader(OTHER) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { app, db, sqlite, member, admin, other, send };
}

const ids = (body: { items: { id: number }[] }) => body.items.map((item) => item.id);

describe("POST /api/domains/:domainId/test-items/expand", () => {
  it("作成済み・削除済み・対象メソッド外の組み合わせを除いて作成し、内訳を返す", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/test-items/expand", member, {
      endpointIds: [1, 2, 3],
      perspectiveIds: [1, 2, 3],
    });
    expect(res.status).toBe(201);
    const body = await readJson(res);

    const createdPairs = body.created.map(([, endpointId, perspectiveId]: number[]) => [
      endpointId,
      perspectiveId,
    ]);
    expect(createdPairs).toEqual([
      [1, 3],
      [2, 1],
      [3, 2],
    ]);
    for (const cell of body.created) {
      expect(cell.slice(3)).toEqual(["NOT_STARTED", "UNDETERMINED", null]);
    }
    expect(body.skipped).toEqual([
      { endpointId: 1, perspectiveId: 1, reason: "method" },
      { endpointId: 1, perspectiveId: 2, reason: "exists" },
      { endpointId: 2, perspectiveId: 2, reason: "exists" },
      { endpointId: 2, perspectiveId: 3, reason: "method" },
      { endpointId: 3, perspectiveId: 1, reason: "method" },
      { endpointId: 3, perspectiveId: 3, reason: "deleted" },
    ]);
  });

  it("他のドメイン・削除済みのエンドポイントや、削除済み・ほかのドメイン固有・遷移フロー対象の診断観点を含むと 400 で何も作らない", async () => {
    const { member, send, db } = await setup();
    await db.insert(perspectives).values({ id: 7, title: "手順飛ばし", target: "FLOW" });
    for (const body of [
      { endpointIds: [1, 5], perspectiveIds: [1] },
      { endpointIds: [4], perspectiveIds: [1] },
      { endpointIds: [1], perspectiveIds: [4] },
      { endpointIds: [1], perspectiveIds: [5] },
      { endpointIds: [1], perspectiveIds: [7] },
    ]) {
      const res = await send("POST", "/api/domains/1/test-items/expand", member, body);
      expect(res.status).toBe(400);
    }
    expect(await db.$count(testItems)).toBe(5);
    const own = await send("POST", "/api/domains/1/test-items/expand", member, {
      endpointIds: [1],
      perspectiveIds: [6],
    });
    expect(own.status).toBe(201);
  });

  it("削除済みドメインには作成できない", async () => {
    const { admin, send } = await setup();
    const res = await send("POST", "/api/domains/3/test-items/expand", admin, {
      endpointIds: [1],
      perspectiveIds: [1],
    });
    expect(res.status).toBe(404);
  });

  it("件数に関わらずバインド数が一定の単一の INSERT で作成する", async () => {
    const countExpandBindings = async (count: number) => {
      const { member, send, sqlite, db } = await setup();
      await db.insert(endpoints).values(
        Array.from({ length: count }, (_, i) => ({
          id: 100 + i,
          domainId: 1,
          method: "GET",
          path: `/bulk/${i}`,
        })),
      );
      const prepare = vi.spyOn(sqlite, "prepare");
      const res = await send("POST", "/api/domains/1/test-items/expand", member, {
        endpointIds: Array.from({ length: count }, (_, i) => 100 + i),
        perspectiveIds: [1, 2],
      });
      expect((await readJson(res)).created).toHaveLength(count * 2);
      const statements = prepare.mock.calls.map(([statement]) => statement);
      const inserts = statements.filter((statement) => /insert into/i.test(statement));
      expect(inserts).toHaveLength(1);
      return statements.map((statement) => statement.split("?").length - 1);
    };

    expect(await countExpandBindings(150)).toEqual(await countExpandBindings(1));
  });

  it("組み合わせの数が上限を超えると 400", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/domains/1/test-items/expand", member, {
      endpointIds: Array.from({ length: 101 }, (_, i) => i + 1),
      perspectiveIds: Array.from({ length: 20 }, (_, i) => i + 1),
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/domains/:domainId/test-items/matrix", () => {
  it("有効なエンドポイントを行、使われている診断観点を列、セルを配列で返す", async () => {
    const { app, member } = await setup();
    const res = await app.request("/api/domains/1/test-items/matrix", { headers: member });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toEqual({
      endpoints: [
        { id: 1, method: "POST", origin: "", path: "/login" },
        { id: 2, method: "GET", origin: "", path: "/users/{id}" },
        { id: 3, method: "DELETE", origin: "", path: "/users/{id}" },
      ],
      perspectives: [{ id: 2, title: "SQLi", category: "入力値検証", sortOrder: 2 }],
      cells: [
        [1, 1, 2, "NOT_STARTED", "UNDETERMINED", null],
        [2, 2, 2, "WIP", "SUSPICIOUS", MEMBER.id],
      ],
      flows: [],
      flowPerspectives: [],
      flowCells: [],
    });
  });

  it("本文（note）や診断観点の説明を読まない", async () => {
    const { app, member, sqlite } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");
    await app.request("/api/domains/1/test-items/matrix", { headers: member });
    const statements = prepare.mock.calls.map(([statement]) => statement);
    const reads = statements.filter((statement) =>
      /from "(test_items|perspectives)"/.test(statement),
    );
    expect(reads.length).toBeGreaterThan(0);
    for (const statement of reads) {
      expect(statement).not.toMatch(/"note"|"description"|"procedure"|"remediation"|"references"/);
    }
  });

  it("削除済みドメインは一般ユーザーには 404", async () => {
    const { app, member } = await setup();
    expect(
      (await app.request("/api/domains/3/test-items/matrix", { headers: member })).status,
    ).toBe(404);
  });
});

describe("GET /api/domains/:domainId/test-items", () => {
  it("削除済みの項目と削除済みエンドポイントの項目を除き、本文を含めずに返す", async () => {
    const { app, member } = await setup();
    const res = await app.request("/api/domains/1/test-items", { headers: member });
    expect(res.status).toBe(200);
    const body = await readJson(res);
    expect(body.total).toBe(2);
    expect(ids(body)).toEqual([1, 2]);
    expect(body.items[1]).toMatchObject({
      endpoint: { method: "GET", path: "/users/{id}" },
      perspective: { title: "SQLi" },
      assignee: { id: MEMBER.id, username: "member" },
      domain: { id: 1, name: "対象" },
    });
    expect(body.items[0]).not.toHaveProperty("note");
  });

  it("result は意味の順（未判定→問題なし→要確認→脆弱性あり）で並べる", async () => {
    const { app, member } = await setup();
    const res = await app.request("/api/domains/1/test-items?sort=result&order=desc", {
      headers: member,
    });
    expect(ids(await readJson(res))).toEqual([2, 1]);
  });

  it("progress・担当者・q を条件にする", async () => {
    const { app, member } = await setup();
    const get = async (query: string) =>
      ids(
        await readJson(
          await app.request(`/api/domains/1/test-items?${query}`, { headers: member }),
        ),
      );
    expect(await get("progress=WIP")).toEqual([2]);
    expect(await get(`assigneeUserId=${MEMBER.id}`)).toEqual([2]);
    expect(await get("assigneeUserId=none")).toEqual([1]);
    const invalid = await app.request("/api/domains/1/test-items?assigneeUserId=abc", {
      headers: member,
    });
    expect(invalid.status).toBe(400);
    expect(await readJson(invalid)).toMatchObject({ error: expect.stringContaining("none") });
    expect(await get("q=login")).toEqual([1]);
  });

  it("assignee は担当者名の部分一致で、未割当の項目を除く", async () => {
    const { app, member } = await setup();
    const get = async (query: string) =>
      ids(
        await readJson(
          await app.request(`/api/domains/1/test-items?${query}`, { headers: member }),
        ),
      );
    expect(await get("assignee=EMB")).toEqual([2]);
    expect(await get("assignee=admin")).toEqual([]);
  });

  it("deleted=only は管理者だけが削除済みを取得でき、削除済みエンドポイントの項目も含む", async () => {
    const { app, db, member, admin } = await setup();
    await db
      .insert(testItems)
      .values({ id: 12, domainId: 1, endpointId: 4, perspectiveId: 1, deleted: true });
    expect(
      (await app.request("/api/domains/1/test-items?deleted=only", { headers: member })).status,
    ).toBe(403);
    const res = await app.request("/api/domains/1/test-items?deleted=only", { headers: admin });
    expect(ids(await readJson(res))).toEqual([12, 5]);
  });

  describe("ソート", () => {
    /** 同じ値の行の並びと、担当者名の大文字・小文字の扱いを見るための項目 */
    async function setupSort() {
      const context = await setup();
      await seedUsers(context.db, [{ id: 4, username: "Zed" }]);
      await context.db
        .update(testItems)
        .set({ assigneeUserId: OTHER.id })
        .where(eq(testItems.id, 1));
      await context.db.insert(testItems).values([
        { id: 10, domainId: 1, endpointId: 2, perspectiveId: 1 },
        { id: 11, domainId: 1, endpointId: 3, perspectiveId: 2, assigneeUserId: 4 },
      ]);
      const get = async (query: string) =>
        ids(
          await readJson(
            await context.app.request(`/api/domains/1/test-items?${query}`, {
              headers: context.member,
            }),
          ),
        );
      return get;
    }

    it("desc は主キーだけを逆にし、同じ値の行はエンドポイント → 診断観点の順のまま", async () => {
      const get = await setupSort();
      expect(await get("sort=progress&order=desc")).toEqual([2, 1, 10, 11]);
      // パスが同じ /users/{id} の GET と DELETE は、desc でもメソッドの順
      expect(await get("sort=endpoint&order=desc")).toEqual([10, 2, 11, 1]);
      expect(await get("sort=perspective&order=desc")).toEqual([1, 2, 11, 10]);
    });

    it("担当者は大文字・小文字を区別せずに並べ、担当なしは asc でも desc でも末尾", async () => {
      const get = await setupSort();
      expect(await get("sort=assignee&order=asc")).toEqual([2, 1, 11, 10]);
      expect(await get("sort=assignee&order=desc")).toEqual([11, 1, 2, 10]);
    });

    it("ページングの total は条件に一致する件数で、範囲外のページでも返す", async () => {
      const get = await setupSort();
      expect(await get("pageSize=25&page=1")).toEqual([1, 10, 2, 11]);
      const res = await readJson(
        await (await setup()).app.request("/api/domains/1/test-items?page=3", {
          headers: { Authorization: await getAuthHeader(MEMBER) },
        }),
      );
      expect(res).toMatchObject({ items: [], total: 2, page: 3 });
    });
  });

  it("D1 の行読み取りを抑えるため、表を結合せず、count(*) OVER() も使わない", async () => {
    // 結合すると項目の数だけ結合先の行を読み、count(*) OVER() はさらに項目数の2倍を読む（measure:d1）
    const { app, member, sqlite } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");
    await app.request("/api/domains/1/test-items?q=SQLi", { headers: member });
    const statements = prepare.mock.calls.map(([statement]) => statement);
    expect(statements.some((statement) => /from "test_items"/.test(statement))).toBe(true);
    for (const statement of statements) {
      expect(statement).not.toMatch(/ join |over\s*\(/i);
    }
  });

  it.each([
    ["perspectiveId=2", /\(domain_id=\? AND deleted=\? AND perspective_id=\?\)/],
    ["endpointId=2", /test_items_endpoint_perspective_uq \(endpoint_id=\?\)/],
    ["flowId=1", /test_items_flow_perspective_uq \(flow_id=\?\)/],
  ])("%s の条件では索引で対象の項目だけを読む", async (query, expectedPlan) => {
    const { app, db, member, sqlite } = await setup();
    await db.insert(flows).values({ id: 1, domainId: 1, name: "購入" });
    await db.insert(testItems).values({ id: 20, domainId: 1, flowId: 1, perspectiveId: 2 });
    const prepare = vi.spyOn(sqlite, "prepare");
    await app.request(`/api/domains/1/test-items?${query}`, { headers: member });
    const statement = prepare.mock.calls
      .map(([sql]) => sql)
      .find((sql) => /from "test_items"/.test(sql));
    if (!statement) throw new Error("test_items を読む文がありません");
    prepare.mockRestore();
    expect(explainQueryPlan(sqlite, statement).join("\n")).toMatch(expectedPlan);
  });

  it("エンドポイントと診断観点を条件にする（他のドメインのエンドポイントは空）", async () => {
    const { app, member } = await setup();
    const get = async (query: string) =>
      ids(
        await readJson(
          await app.request(`/api/domains/1/test-items?${query}`, { headers: member }),
        ),
      );
    expect(await get("endpointId=2")).toEqual([2]);
    expect(await get("endpointId=5")).toEqual([]);
    expect(await get("perspectiveId=2")).toEqual([1, 2]);
    expect(await get("q=SQLi&result=SUSPICIOUS")).toEqual([2]);
  });
});

describe("/api/test-items/:id", () => {
  it("GET は本文と、この診断項目を紐づけた削除されていない Finding を返す", async () => {
    const { app, db, member } = await setup();
    await db.insert(findings).values([
      { id: 1, domainId: 1, title: "関連" },
      { id: 4, domainId: 1, title: "削除済み", deleted: true },
      { id: 5, domainId: 1, title: "発生箇所だけ" },
    ]);
    await db.insert(findingTestItems).values([
      { findingId: 1, testItemId: 1 },
      { findingId: 4, testItemId: 1 },
    ]);
    // 同じエンドポイントの発生箇所（認可のセルを含む）があっても、紐づけが無ければ関連にしない
    await db.insert(findingLocations).values({ findingId: 5, endpointId: 1 });
    const res = await app.request("/api/test-items/1", { headers: member });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toMatchObject({
      id: 1,
      note: "メモ",
      endpoint: { id: 1, method: "POST", path: "/login", deleted: false },
      perspective: { id: 2, title: "SQLi" },
      relatedFindings: [{ id: 1, title: "関連" }],
    });
  });

  it("関連する Finding は紐づけの索引から引き、削除されていない Finding を走査しない", async () => {
    const { app, member, sqlite } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");
    await app.request("/api/test-items/1", { headers: member });
    const statement = prepare.mock.calls
      .map(([sql]) => sql)
      .find((sql) => /"finding_test_items"/.test(sql));
    if (!statement) throw new Error("finding_test_items を読む文がありません");
    prepare.mockRestore();
    const plan = explainQueryPlan(sqlite, statement).join("\n");
    expect(plan).toMatch(/finding_test_items_test_item_id_idx \(test_item_id=\?\)/);
    // Finding は紐づいた id で1行ずつ引く
    expect(plan).toMatch(/SEARCH findings .*(INTEGER PRIMARY KEY|rowid=\?)/);
  });

  it("削除済みの項目・削除済みエンドポイントの項目は一般ユーザーには 404", async () => {
    const { app, member, admin } = await setup();
    expect((await app.request("/api/test-items/3", { headers: member })).status).toBe(404);
    expect((await app.request("/api/test-items/5", { headers: member })).status).toBe(404);
    expect((await app.request("/api/test-items/5", { headers: admin })).status).toBe(200);
  });

  it("PATCH の progress / result / 担当は version なしで後勝ちにし、version を進めない", async () => {
    const { member, other, send } = await setup();
    const first = await send("PATCH", "/api/test-items/1", member, { progress: "WIP" });
    expect(first.status).toBe(200);
    const second = await send("PATCH", "/api/test-items/1", other, {
      progress: "COMPLETED",
      result: "VULNERABLE",
      assigneeUserId: OTHER.id,
    });
    expect(await readJson(second)).toMatchObject({
      progress: "COMPLETED",
      result: "VULNERABLE",
      assigneeUserId: OTHER.id,
      note: "メモ",
      version: 1,
    });
  });

  it("PATCH の note は version が一致したときだけ更新し、不一致は 409", async () => {
    const { member, send } = await setup();
    expect((await send("PATCH", "/api/test-items/1", member, { note: "x" })).status).toBe(400);

    const ok = await send("PATCH", "/api/test-items/1", member, { note: "更新", version: 1 });
    expect(await readJson(ok)).toMatchObject({ note: "更新", version: 2 });

    const stale = await send("PATCH", "/api/test-items/1", member, {
      note: "古い",
      result: "PASSED",
      version: 1,
    });
    expect(stale.status).toBe(409);
  });

  it("PATCH で存在しない担当者は 400、空の本文は 400", async () => {
    const { member, send } = await setup();
    expect((await send("PATCH", "/api/test-items/1", member, { assigneeUserId: 999 })).status).toBe(
      400,
    );
    expect((await send("PATCH", "/api/test-items/1", member, {})).status).toBe(400);
  });

  it("PATCH は取得後にエンドポイントが削除されたら一般ユーザーには 404（note の更新でも 409 にしない）", async () => {
    const { member, send, sqlite } = await setup();
    // 存在確認の SELECT と UPDATE の間にエンドポイントが削除された状況を再現する
    const prepare = sqlite.prepare.bind(sqlite);
    vi.spyOn(sqlite, "prepare").mockImplementation((statement: string) => {
      if (/^update "test_items"/i.test(statement)) {
        prepare("UPDATE endpoints SET deleted = 1 WHERE id = 1").run();
      }
      return prepare(statement);
    });
    const res = await send("PATCH", "/api/test-items/1", member, { note: "x", version: 1 });
    expect(res.status).toBe(404);
  });

  it("DELETE は管理者だけが論理削除でき、復元できる。削除した組み合わせは作成で deleted として返す", async () => {
    const { member, admin, send } = await setup();
    expect((await send("DELETE", "/api/test-items/1", member)).status).toBe(403);
    expect((await send("DELETE", "/api/test-items/1", admin)).status).toBe(200);

    const expand = await send("POST", "/api/domains/1/test-items/expand", member, {
      endpointIds: [1],
      perspectiveIds: [2],
    });
    expect((await readJson(expand)).skipped).toEqual([
      { endpointId: 1, perspectiveId: 2, reason: "deleted" },
    ]);

    expect((await send("PUT", "/api/test-items/1/restore", member)).status).toBe(403);
    const restored = await send("PUT", "/api/test-items/1/restore", admin);
    expect(await readJson(restored)).toMatchObject({ id: 1, deleted: false, deletedAt: null });

    // 削除・復元も更新として version を進めるので、削除前の version で送った note は競合になる
    const staleNote = await send("PATCH", "/api/test-items/1", member, { note: "x", version: 1 });
    expect(staleNote.status).toBe(409);
  });
});

describe("PUT /api/domains/:domainId/test-items/bulk", () => {
  it("指定したドメインの有効な項目だけを1文で更新する（削除済みエンドポイントの項目は除く）", async () => {
    const { member, send, db, sqlite } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");
    const res = await send("PUT", "/api/domains/1/test-items/bulk", member, {
      testItemIds: [1, 2, 3, 4],
      assigneeUserId: OTHER.id,
    });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toEqual({ updatedIds: [1, 2] });
    const updates = prepare.mock.calls.filter(([statement]) => /^update/i.test(statement));
    expect(updates).toHaveLength(1);

    const [otherDomainItem] = await db.select().from(testItems).where(eq(testItems.id, 4));
    expect(otherDomainItem.assigneeUserId).toBe(MEMBER.id);
  });

  it("指定した項目だけを変え、省略した項目は現在値を保つ", async () => {
    const { member, send, db } = await setup();
    const [before] = await db.select().from(testItems).where(eq(testItems.id, 2));
    const res = await send("PUT", "/api/domains/1/test-items/bulk", member, {
      testItemIds: [2],
      progress: "SKIPPED",
      result: "SUSPICIOUS",
    });
    expect(await readJson(res)).toEqual({ updatedIds: [2] });
    const [after] = await db.select().from(testItems).where(eq(testItems.id, 2));
    expect(after).toMatchObject({
      progress: "SKIPPED",
      result: "SUSPICIOUS",
      assigneeUserId: before.assigneeUserId,
      note: before.note,
    });
  });

  it("null で担当を外し、存在しない担当者と変更する項目の無い要求は 400", async () => {
    const { member, send } = await setup();
    const cleared = await send("PUT", "/api/domains/1/test-items/bulk", member, {
      testItemIds: [2],
      assigneeUserId: null,
    });
    expect(await readJson(cleared)).toEqual({ updatedIds: [2] });
    const missing = await send("PUT", "/api/domains/1/test-items/bulk", member, {
      testItemIds: [2],
      assigneeUserId: 999,
    });
    expect(missing.status).toBe(400);
    const empty = await send("PUT", "/api/domains/1/test-items/bulk", member, {
      testItemIds: [2],
    });
    expect(empty.status).toBe(400);
  });
});

describe("GET /api/users/:id/test-items", () => {
  it("本人は自分の担当診断項目を、すべてのドメインから取得できる", async () => {
    const { app, member } = await setup();
    const res = await app.request(`/api/users/${MEMBER.id}/test-items`, { headers: member });
    expect(res.status).toBe(200);
    const body = await readJson(res);
    expect(ids(body)).toEqual([4, 2]);
    expect(body.items.map((item: { domain: { name: string } }) => item.domain.name)).toEqual([
      "別ドメイン",
      "対象",
    ]);
  });

  it("担当診断項目はドメイン名で並べられる（ドメイン単位の一覧では使えない）", async () => {
    const { app, member } = await setup();
    const res = await app.request(`/api/users/${MEMBER.id}/test-items?sort=domain&order=desc`, {
      headers: member,
    });
    expect(ids(await readJson(res))).toEqual([2, 4]);
    const domainList = await app.request("/api/domains/1/test-items?sort=domain", {
      headers: member,
    });
    expect(domainList.status).toBe(400);
  });

  it("担当診断項目はドメイン名・エンドポイントのパス・診断観点のタイトルの列で検索できる", async () => {
    const { app, db, member } = await setup();
    await db
      .insert(testItems)
      .values({ id: 14, domainId: 1, endpointId: 1, perspectiveId: 3, assigneeUserId: MEMBER.id });
    const get = async (search: string) =>
      ids(
        await readJson(
          await app.request(`/api/users/${MEMBER.id}/test-items?${search}`, { headers: member }),
        ),
      );
    expect(await get(`domain=${encodeURIComponent("別")}`)).toEqual([4]);
    expect(await get("endpoint=users")).toEqual([2]);
    expect(await get("endpoint=get")).toEqual([4, 2]);
    expect(await get("perspective=csrf")).toEqual([14]);
    expect(await get(`domain=${encodeURIComponent("対象")}&perspective=SQLi`)).toEqual([2]);
    // 候補から選んだドメインは id で完全一致にする
    expect(await get("domainId=2")).toEqual([4]);
    expect(await get("domainId=1&perspective=SQLi")).toEqual([2]);
  });

  it("他人の担当診断項目は管理者だけが取得できる", async () => {
    const { app, other, admin } = await setup();
    expect(
      (await app.request(`/api/users/${MEMBER.id}/test-items`, { headers: other })).status,
    ).toBe(403);
    const res = await app.request(`/api/users/${MEMBER.id}/test-items`, { headers: admin });
    expect((await readJson(res)).total).toBe(2);
  });

  it("削除済みドメインの項目は管理者にだけ見せる", async () => {
    const { app, db, member, admin } = await setup();
    await db.insert(endpoints).values({ id: 6, domainId: 3, method: "GET", path: "/archived" });
    await db
      .insert(testItems)
      .values({ id: 13, domainId: 3, endpointId: 6, perspectiveId: 2, assigneeUserId: MEMBER.id });
    const get = async (headers: Record<string, string>) =>
      ids(await readJson(await app.request(`/api/users/${MEMBER.id}/test-items`, { headers })));
    expect(await get(member)).toEqual([4, 2]);
    expect(await get(admin)).toEqual([4, 13, 2]);
  });
});

describe("ユーザー削除", () => {
  it("削除したユーザーが担当していた診断項目の担当を外す", async () => {
    const { admin, send, db } = await setup();
    expect((await send("DELETE", `/api/users/${MEMBER.id}`, admin)).status).toBe(200);
    const rows = await db.select().from(testItems).where(eq(testItems.id, 2));
    expect(rows[0].assigneeUserId).toBeNull();
  });
});
