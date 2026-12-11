import {
  SYNC_ROW_KINDS,
  type SyncRevisionsResponse,
  type SyncRowsResponse,
  type SyncSnapshot,
  type SyncSnapshotsResponse,
  type SyncStampsResponse,
} from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  attributes,
  authzCells,
  authzSplitEndpoints,
  domainCredentials,
  domainCredentialUsers,
  domainRoles,
  domains as domainsTable,
  endpoints,
  findings as findingsTable,
  findingTemplates,
  flowSteps,
  flows,
  perspectives,
  scanRunEndpoints,
  scanRunFiles,
  scanRuns,
  testItems,
  users as usersTable,
} from "../../db/schema";
import { apiRoutes } from "../../routes";
import { createTestApiToken, createTestApp, getToken, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { explainQueryPlan } from "../../test/test-db";

async function setup() {
  const { app, db, sqlite } = createTestApp({ routes: apiRoutes });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domainsTable).values([
    { id: 10, name: "D10", url: "https://a.example.com", createdAt: "2026-09-01T00:00:00.000Z" },
    { id: 20, name: "D20", url: "https://b.example.com", createdAt: "2026-09-02T00:00:00.000Z" },
  ]);
  await db.insert(findingsTable).values([
    {
      id: 100,
      title: "XSS",
      domainId: 10,
      assignedUserId: MEMBER.id,
      description: "説明",
      createdAt: "2026-09-03T00:00:00.000Z",
    },
    { id: 101, title: "SQLi", domainId: 10, assignedUserId: MEMBER.id },
    { id: 200, title: "CSRF", domainId: 20, assignedUserId: MEMBER.id },
  ]);
  await db.insert(findingTemplates).values({ id: 1, title: "テンプレート" });
  const tokens = { member: await getToken(MEMBER), admin: await getToken(ADMIN) };
  const send = async <T = unknown>(
    token: keyof typeof tokens,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await app.request(path, {
      method,
      headers: { Authorization: `Bearer ${tokens[token]}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await readJson<T>(res) };
  };
  const ids = (body: SyncSnapshotsResponse) => body.items.map((item) => item.id);
  return { app, db, sqlite, send, ids };
}

describe("GET /api/sync/revisions", () => {
  it("対象をまたいで記録の順に、変更後のバージョン・変わった項目・変更前の値を返す", async () => {
    const { send } = await setup();
    await send("member", "PUT", "/api/findings/100", { title: "XSS（反射型）", version: 1 });
    await send("member", "PUT", "/api/templates/1", { title: "T2", category: "入力" });
    await send("admin", "PUT", "/api/domains/10", { name: "D10b" });

    const { status, body } = await send<SyncRevisionsResponse>(
      "member",
      "GET",
      "/api/sync/revisions?after=0",
    );

    expect(status).toBe(200);
    expect(body.next).toBeNull();
    expect(body.items).toMatchObject([
      {
        entityType: "finding",
        entityId: 100,
        version: 2,
        changedFields: ["title"],
        before: { title: "XSS" },
        user: { id: MEMBER.id, username: MEMBER.username },
      },
      {
        entityType: "template",
        entityId: 1,
        version: 2,
        changedFields: ["title", "category"],
        before: { title: "テンプレート", category: "" },
      },
      {
        entityType: "domain",
        entityId: 10,
        version: 2,
        changedFields: ["name"],
        before: { name: "D10" },
        user: { id: ADMIN.id, username: ADMIN.username },
      },
    ]);
    expect(body.items.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(Date.parse(body.items[0].createdAt)).not.toBeNaN();
  });

  it("after より後を limit 件ずつ返し、続きがあるときだけ next を返す", async () => {
    const { send } = await setup();
    for (const title of ["A", "B", "C"]) {
      await send("member", "PUT", "/api/templates/1", { title });
    }

    const first = await send<SyncRevisionsResponse>(
      "member",
      "GET",
      "/api/sync/revisions?after=0&limit=2",
    );
    expect(first.body.items.map((item) => item.id)).toEqual([1, 2]);
    expect(first.body.next).toBe(2);

    const second = await send<SyncRevisionsResponse>(
      "member",
      "GET",
      "/api/sync/revisions?after=2&limit=2",
    );
    expect(second.body.items.map((item) => item.id)).toEqual([3]);
    expect(second.body.next).toBeNull();
  });

  it("全項目を残した行も、変わった項目の変更前の値だけを返す", async () => {
    const { db, send } = await setup();
    // バージョンが 20 の倍数のとき、行には全項目が残る
    await db.update(findingTemplates).set({ version: 20 }).where(eq(findingTemplates.id, 1));

    await send("member", "PUT", "/api/templates/1", { title: "T2" });

    const { body } = await send<SyncRevisionsResponse>("member", "GET", "/api/sync/revisions");
    expect(body.items).toMatchObject([{ version: 21, changedFields: ["title"] }]);
    expect(body.items[0].before).toEqual({ title: "テンプレート" });
  });

  it("削除済みの対象の行は、管理者にも変更前の値を返さない", async () => {
    const { send } = await setup();
    await send("member", "PUT", "/api/findings/100", { title: "秘密", version: 1 });
    await send("admin", "DELETE", "/api/findings/100");
    await send("member", "PUT", "/api/findings/200", { title: "CSRF2", version: 1 });
    await send("admin", "DELETE", "/api/domains/20");
    await send("member", "PUT", "/api/templates/1", { title: "秘密" });
    await send("admin", "DELETE", "/api/templates/1");

    const { body } = await send<SyncRevisionsResponse>("admin", "GET", "/api/sync/revisions");

    expect(
      body.items.map((item) => [item.entityType, item.entityId, item.changedFields, item.before]),
    ).toEqual([
      ["finding", 100, ["title"], null],
      ["finding", 100, ["deleted"], null],
      // ドメインが削除済みの Finding も見えない
      ["finding", 200, ["title"], null],
      ["domain", 20, ["deleted"], null],
      ["template", 1, ["title"], null],
      ["template", 1, ["deleted"], null],
    ]);
  });
});

describe("GET /api/sync/{findings|templates|domains}", () => {
  it("Finding の今のバージョンと全項目を id 順に返し、after と limit で続きを読める", async () => {
    const { send, ids } = await setup();

    const first = await send<SyncSnapshotsResponse>("member", "GET", "/api/sync/findings?limit=2");

    expect(first.status).toBe(200);
    expect(ids(first.body)).toEqual([100, 101]);
    expect(first.body.next).toBe(101);
    expect(first.body.items[0]).toMatchObject({
      id: 100,
      version: 1,
      domainId: 10,
      createdAt: "2026-09-03T00:00:00.000Z",
      data: {
        title: "XSS",
        description: "説明",
        assignedUserId: MEMBER.id,
        locations: [],
        testItemIds: [],
        flowIds: [],
        references: [],
      },
    });
    const second = await send<SyncSnapshotsResponse>(
      "member",
      "GET",
      "/api/sync/findings?limit=2&after=101",
    );
    expect(ids(second.body)).toEqual([200]);
    expect(second.body.next).toBeNull();
  });

  it("ids と domainId を指定できる", async () => {
    const { send, ids } = await setup();

    const byIds = await send<SyncSnapshotsResponse>(
      "member",
      "GET",
      "/api/sync/findings?ids=200,100,999",
    );
    expect(ids(byIds.body)).toEqual([100, 200]);

    const byDomain = await send<SyncSnapshotsResponse>(
      "member",
      "GET",
      "/api/sync/findings?domainId=10",
    );
    expect(ids(byDomain.body)).toEqual([100, 101]);
  });

  it("削除済みの Finding・ドメインと、削除済みのドメインの Finding は管理者にも返さない", async () => {
    const { send, ids } = await setup();
    await send("admin", "DELETE", "/api/findings/100");
    await send("admin", "DELETE", "/api/domains/20");

    const findings = await send<SyncSnapshotsResponse>("admin", "GET", "/api/sync/findings");
    expect(ids(findings.body)).toEqual([101]);
    const domains = await send<SyncSnapshotsResponse>("admin", "GET", "/api/sync/domains");
    expect(ids(domains.body)).toEqual([10]);
  });

  it("ドメインは報告書の設定とそのバージョンを、テンプレートは全項目を返す", async () => {
    const { send } = await setup();

    const domains = await send<SyncSnapshotsResponse>("member", "GET", "/api/sync/domains?ids=10");
    expect(domains.body.items).toMatchObject([
      {
        id: 10,
        version: 1,
        reportConfigVersion: 1,
        createdAt: "2026-09-01T00:00:00.000Z",
        data: { name: "D10", url: "https://a.example.com", reportLayout: "standard" },
      },
    ]);

    const templates = await send<SyncSnapshotsResponse>("member", "GET", "/api/sync/templates");
    expect(templates.body.items).toMatchObject([
      { id: 1, version: 1, data: { title: "テンプレート", category: "", attributeIds: [] } },
    ]);
  });

  it("ドメインは主キーの範囲で読み、削除されていないドメインをすべて読まない", async () => {
    const { sqlite, send } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");

    await send("member", "GET", "/api/sync/domains?after=10");

    const statement = prepare.mock.calls
      .map(([source]) => source)
      .find((source) => source.includes("field_0") && source.includes('FROM "domains"'));
    expect(explainQueryPlan(sqlite, statement ?? "")).toEqual([
      "SEARCH domains USING INTEGER PRIMARY KEY (rowid>?)",
    ]);
  });

  it("添付の URL に署名を付けない", async () => {
    const { db, send } = await setup();
    const description = "![図](/api/attachments/123e4567-e89b-12d3-a456-426614174000.png)";
    await db.update(findingsTable).set({ description }).where(eq(findingsTable.id, 100));
    // 他の API は応答で署名を付ける
    const detail = await send<{ description: string }>("member", "GET", "/api/findings/100");
    expect(detail.body.description).toContain("?exp=");

    const snapshots = await send<SyncSnapshotsResponse>(
      "member",
      "GET",
      "/api/sync/findings?ids=100",
    );
    expect(snapshots.body.items[0].data.description).toBe(description);

    await send("member", "PUT", "/api/findings/100", { description: "後", version: 1 });
    const feed = await send<SyncRevisionsResponse>("member", "GET", "/api/sync/revisions");
    expect(feed.body.items[0].before).toEqual({ description });
  });

  it("不正なクエリは 400、未認証は 401、API トークンでも読める", async () => {
    const { app, db, send } = await setup();

    expect((await send("member", "GET", "/api/sync/findings?limit=0")).status).toBe(400);
    expect((await send("member", "GET", "/api/sync/findings?ids=a")).status).toBe(400);
    expect((await send("member", "GET", "/api/sync/domains?domainId=10")).status).toBe(400);
    expect((await app.request("/api/sync/revisions")).status).toBe(401);

    const headers = { Authorization: `Bearer ${await createTestApiToken(db, MEMBER.id)}` };
    expect((await app.request("/api/sync/unknown", { headers })).status).toBe(404);
    const res = await app.request("/api/sync/templates", { headers });
    expect(res.status).toBe(200);
    expect((await readJson<{ items: SyncSnapshot[] }>(res)).items).toHaveLength(1);
  });
});

describe("GET /api/sync/{バージョンの記録を持たない種類}", () => {
  async function setupRows() {
    const context = await setup();
    const { db } = context;
    await db.insert(usersTable).values({ id: 9, username: "carol", passwordHash: "x" });
    // マイグレーションで入る属性と重ならない ID
    await db.insert(attributes).values({ id: 100, name: "同期のテスト用" });
    await db.insert(endpoints).values([
      {
        id: 1,
        domainId: 10,
        method: "GET",
        path: "/a",
        parameters: [{ name: "q", in: "query", required: false }],
      },
      { id: 2, domainId: 10, method: "POST", path: "/b", deleted: true },
      { id: 3, domainId: 20, method: "GET", path: "/c" },
    ]);
    await db.insert(domainRoles).values([
      { id: 1, domainId: 10, name: "一般", sortOrder: 0 },
      { id: 2, domainId: 10, name: "管理者", sortOrder: 1, deleted: true },
    ]);
    await db.insert(flows).values({ id: 1, domainId: 10, name: "購入", description: "説明" });
    await db.insert(flowSteps).values([
      { flowId: 1, sortOrder: 1, content: "2 番目", endpointId: null, roleId: 1 },
      { flowId: 1, sortOrder: 0, content: "1 番目", endpointId: 1, roleId: null },
    ]);
    await db.insert(perspectives).values([
      {
        id: 1,
        title: "SQLi",
        description: "診断観点",
        attributeIds: [100],
        appliesToMethods: ["GET"],
        defaultTemplateId: 1,
      },
      { id: 2, title: "削除済み", deleted: true },
      { id: 3, title: "ドメインの診断観点", domainId: 20 },
    ]);
    await db.insert(testItems).values([
      { id: 1, domainId: 10, endpointId: 1, perspectiveId: 1, note: "メモ", assigneeUserId: 9 },
      { id: 2, domainId: 10, flowId: 1, perspectiveId: 1, deleted: true },
    ]);
    await db.insert(authzCells).values([
      { endpointId: 1, roleId: 1, target: "OWN", expected: "ALLOW", actual: "ALLOW", note: "n" },
      { endpointId: 1, roleId: 2, target: "OWN", expected: "DENY" },
    ]);
    await db
      .insert(domainCredentials)
      .values({ id: 1, domainId: 10, roleId: 1, username: "user1", password: "p@ss", note: "n" });
    await db.insert(domainCredentialUsers).values([
      { credentialId: 1, userId: 9 },
      { credentialId: 1, userId: MEMBER.id },
    ]);
    await db.insert(scanRuns).values({
      id: 1,
      domainId: 10,
      tool: "nuclei",
      command: "nuclei -u x",
      executedAt: "2026-10-01T00:00:00.000Z",
      createdByUserId: MEMBER.id,
    });
    await db.insert(scanRunEndpoints).values({ scanRunId: 1, endpointId: 1 });
    const rows = async (kind: string, query = "") =>
      (await context.send<SyncRowsResponse>("member", "GET", `/api/sync/${kind}${query}`)).body;
    return { ...context, rows };
  }

  it("出力が変わった種類は、変更の回数（stamps）も変わる", async () => {
    const { db, sqlite, send } = await setupRows();
    await db.insert(flows).values({ id: 2, domainId: 10, name: "退会" });
    await db.insert(testItems).values([
      { id: 3, domainId: 10, flowId: 2, perspectiveId: 1 },
      { id: 4, domainId: 20, endpointId: 3, perspectiveId: 1 },
    ]);
    await db.insert(scanRunFiles).values({
      id: 1,
      scanRunId: 1,
      filename: "a.json",
      size: 1,
      storageKey: "k",
      contentType: "application/json",
    });
    const outputs = {
      ...Object.fromEntries(SYNC_ROW_KINDS.map((kind) => [kind, `/api/sync/${kind}?limit=500`])),
      templates: "/api/sync/templates",
      users: "/api/users/options",
      // 診断項目は、ドメインごとの回数でも変更を表す
      "test-items?domainId=10": "/api/sync/test-items?domainId=10&limit=500",
      "test-items?domainId=20": "/api/sync/test-items?domainId=20&limit=500",
    };
    const read = async () => {
      const { body } = await send<SyncStampsResponse>("member", "GET", "/api/sync/stamps");
      const entries = await Promise.all(
        Object.entries(outputs).map(async ([kind, path]) => [
          kind,
          JSON.stringify((await send("member", "GET", path)).body),
        ]),
      );
      const byDomain = Object.entries(body.testItemsByDomain ?? {}).map(([domainId, n]) => [
        `test-items?domainId=${domainId}`,
        n,
      ]);
      return {
        stamps: { ...body.stamps, ...Object.fromEntries(byDomain) },
        output: Object.fromEntries(entries),
      };
    };

    // 同期の API の出力を変える書き込み。生 SQL と、外部キーの CASCADE・SET NULL を含む
    const changes: Record<string, () => unknown> = {
      診断項目の更新: () => db.update(testItems).set({ note: "変更" }).where(eq(testItems.id, 3)),
      エンドポイントの分割: () => db.insert(authzSplitEndpoints).values({ endpointId: 3 }),
      遷移フローの手順の削除: () => db.delete(flowSteps).where(eq(flowSteps.flowId, 1)),
      遷移フローの削除: () => db.update(flows).set({ deleted: true }).where(eq(flows.id, 2)),
      ロールの復元: () =>
        db.update(domainRoles).set({ deleted: false }).where(eq(domainRoles.id, 2)),
      認可のセルの更新: () => db.update(authzCells).set({ note: "変更" }),
      エンドポイントの削除: () =>
        db.update(endpoints).set({ deleted: true }).where(eq(endpoints.id, 1)),
      診断用アカウントの更新: () => db.update(domainCredentials).set({ note: "変更" }),
      診断用アカウントの使用者の割り当ての削除: () =>
        db.delete(domainCredentialUsers).where(eq(domainCredentialUsers.userId, MEMBER.id)),
      ユーザーの削除: () => sqlite.exec("DELETE FROM users WHERE id = 9"),
      スキャン記録のファイルの削除: () => db.delete(scanRunFiles),
      スキャン記録の対象の削除: () => db.delete(scanRunEndpoints),
      スキャン記録の削除: () => db.delete(scanRuns),
      属性の使用箇所の書き換え: () => sqlite.exec("UPDATE perspectives SET attribute_ids = '[]'"),
      属性の削除: () => db.delete(attributes).where(eq(attributes.id, 100)),
      テンプレートの論理削除: () => db.update(findingTemplates).set({ deleted: true }),
      テンプレートの復元: () => db.update(findingTemplates).set({ deleted: false }),
      テンプレートの削除: () => db.delete(findingTemplates),
      ドメインの削除: () =>
        db.update(domainsTable).set({ deleted: true }).where(eq(domainsTable.id, 20)),
      ドメインの復元: () =>
        db.update(domainsTable).set({ deleted: false }).where(eq(domainsTable.id, 20)),
    };
    for (const [name, change] of Object.entries(changes)) {
      const before = await read();
      await change();
      const after = await read();
      const changed = Object.keys(outputs).filter(
        (kind) => before.output[kind] !== after.output[kind],
      );
      expect(changed, name).not.toEqual([]);
      for (const kind of changed) {
        expect(after.stamps[kind], `${name}: ${kind}`).not.toBe(before.stamps[kind]);
      }
    }

    // 読むまでの 2 回目以降の変更は書き込みにならず、読んだ後の変更は必ず数を変える
    const { stamps } = await read();
    await db.update(testItems).set({ note: "1 回目" }).where(eq(testItems.id, 3));
    await db.update(testItems).set({ note: "2 回目" }).where(eq(testItems.id, 3));
    const next = (await read()).stamps;
    for (const kind of ["test-items", "test-items?domainId=10"]) {
      expect(next[kind], kind).toBe((stamps[kind] as number) + 1);
    }
    await db.update(testItems).set({ note: "3 回目" }).where(eq(testItems.id, 3));
    const last = (await read()).stamps;
    for (const kind of ["test-items", "test-items?domainId=10"]) {
      expect(last[kind], kind).toBe((next[kind] as number) + 1);
    }
  });

  it("診断項目のドメインごとの回数は、遷移フローの手順の保存とほかのドメインの変更では変わらない", async () => {
    const { db, send } = await setupRows();
    await db.insert(testItems).values({ id: 4, domainId: 20, endpointId: 3, perspectiveId: 1 });
    const read = async () =>
      (await send<SyncStampsResponse>("member", "GET", "/api/sync/stamps")).body
        .testItemsByDomain ?? {};
    const before = await read();

    const saved = await send("member", "PUT", "/api/flows/1", {
      name: "購入",
      description: "説明",
      steps: [{ content: "新しい手順", endpointId: 1, roleId: null }],
      version: 1,
    });
    // ドメイン 10 の診断項目 1 は、ドメイン 20 の一括変更では変わらない
    const bulk = await send("member", "PUT", "/api/domains/20/test-items/bulk", {
      testItemIds: [1, 4],
      progress: "WIP",
    });

    expect([saved.status, bulk.status]).toEqual([200, 200]);
    const after = await read();
    expect(after["10"]).toBe(before["10"]);
    expect(after["20"]).not.toBe(before["20"]);
  });

  it("同期 CLI が version を送った更新だけ、不一致を 409 にする", async () => {
    const { db, send } = await setupRows();
    await db.insert(authzSplitEndpoints).values({ endpointId: 1 });
    const credential = { username: "user1", password: "p", roleId: 1, userIds: [9] };
    const cell = { endpointId: 1, roleId: 1, expected: "DENY" };
    const updates: [string, string, Record<string, unknown>][] = [
      ["属性", "/api/attributes/100", { name: "変更" }],
      ["診断観点", "/api/perspectives/1", { title: "変更" }],
      ["ロール", "/api/authz/roles/1", { name: "変更" }],
      ["診断用アカウント", "/api/credentials/1", credential],
      ["認可のセル", "/api/authz/cells", cell],
    ];
    for (const [name, path, body] of updates) {
      // 画面は version を送らない。保存は通り、version は増える
      const saved = await send<{ version: number }>("admin", "PUT", path, body);
      expect([saved.status, saved.body.version], name).toEqual([200, 2]);
      expect((await send("admin", "PUT", path, { ...body, version: 1 })).status, name).toBe(409);
      expect((await send("admin", "PUT", path, { ...body, version: 2 })).status, name).toBe(200);
    }
    // 不一致のときは、診断用アカウントの使用者の紐づけも変えない
    await send("admin", "PUT", "/api/credentials/1", { ...credential, userIds: [], version: 1 });
    expect(await db.select().from(domainCredentialUsers)).toEqual([{ credentialId: 1, userId: 9 }]);
    // 存在しない行は 404 のまま
    expect(
      (await send("admin", "PUT", "/api/attributes/999", { name: "x", version: 1 })).status,
    ).toBe(404);

    // セルの version 0 は「行が無いこと」。行が無ければ作成し、先に作成されていれば 409
    const other = { ...cell, target: "OTHER", version: 0 };
    expect((await send("admin", "PUT", "/api/authz/cells", other)).status).toBe(200);
    expect((await send("admin", "PUT", "/api/authz/cells", other)).status).toBe(409);
  });

  it("種類ごとに、保存値を参照の ID のまま返す", async () => {
    const { db, rows } = await setupRows();
    await db.insert(authzSplitEndpoints).values({ endpointId: 3 });

    expect((await rows("endpoints")).items).toEqual([
      {
        id: 1,
        domainId: 10,
        version: 1,
        data: {
          origin: "",
          method: "GET",
          path: "/a",
          description: "",
          parameters: [{ name: "q", in: "query", required: false }],
          source: "manual",
          assigneeUserId: null,
          authzSplit: false,
        },
      },
      expect.objectContaining({
        id: 3,
        domainId: 20,
        data: expect.objectContaining({ authzSplit: true }),
      }),
    ]);
    expect((await rows("flows")).items).toEqual([
      {
        id: 1,
        domainId: 10,
        version: 1,
        data: {
          name: "購入",
          description: "説明",
          steps: [
            { content: "1 番目", endpointId: 1, roleId: null },
            { content: "2 番目", endpointId: null, roleId: 1 },
          ],
        },
      },
    ]);
    expect((await rows("test-items")).items).toEqual([
      {
        id: 1,
        domainId: 10,
        version: 1,
        data: {
          endpointId: 1,
          flowId: null,
          perspectiveId: 1,
          progress: "NOT_STARTED",
          result: "UNDETERMINED",
          assigneeUserId: 9,
          note: "メモ",
        },
      },
    ]);
    expect((await rows("roles")).items).toEqual([
      { id: 1, domainId: 10, version: 1, data: { name: "一般", sortOrder: 0 } },
    ]);
    expect((await rows("authz-cells")).items).toEqual([
      {
        id: expect.any(Number),
        domainId: 10,
        version: 1,
        data: {
          endpointId: 1,
          roleId: 1,
          target: "OWN",
          expected: "ALLOW",
          actual: "ALLOW",
          note: "n",
        },
      },
    ]);
    expect((await rows("credentials")).items).toEqual([
      {
        id: 1,
        domainId: 10,
        version: 1,
        data: {
          username: "user1",
          password: "p@ss",
          note: "n",
          roleId: 1,
          userIds: [MEMBER.id, 9],
        },
      },
    ]);
    expect((await rows("scan-runs")).items).toEqual([
      {
        id: 1,
        domainId: 10,
        version: 1,
        data: {
          tool: "nuclei",
          command: "nuclei -u x",
          note: "",
          executedAt: "2026-10-01T00:00:00.000Z",
          endpointIds: [1],
          createdByUserId: MEMBER.id,
          files: [],
        },
      },
    ]);
    expect((await rows("perspectives")).items).toEqual([
      {
        id: 1,
        version: 1,
        data: {
          title: "SQLi",
          category: "",
          description: "診断観点",
          procedure: "",
          remediation: "",
          references: [],
          target: "ENDPOINT",
          appliesToMethods: ["GET"],
          attributeIds: [100],
          defaultTemplateId: 1,
          domainId: null,
          sortOrder: 0,
        },
      },
      expect.objectContaining({ id: 3, data: expect.objectContaining({ domainId: 20 }) }),
    ]);
    expect((await rows("attributes")).items).toContainEqual({
      id: 100,
      version: 1,
      data: { name: "同期のテスト用" },
    });
  });

  it("削除済みのドメインの配下は返さない", async () => {
    const { send, rows } = await setupRows();
    await send("admin", "DELETE", "/api/domains/10");

    for (const kind of [
      "flows",
      "test-items",
      "roles",
      "authz-cells",
      "credentials",
      "scan-runs",
    ]) {
      expect((await rows(kind)).items, kind).toEqual([]);
    }
    expect((await rows("endpoints")).items.map((item) => item.id)).toEqual([3]);

    // ドメインの診断観点も、ドメインが削除されると返さない
    await send("admin", "DELETE", "/api/domains/20");
    expect((await rows("perspectives")).items.map((item) => item.id)).toEqual([1]);
    // 除いた行があっても、続きを読める
    expect(await rows("perspectives", "?limit=1&after=2")).toEqual({ items: [], next: 3 });
  });

  it("削除済みのエンドポイント・遷移フロー・ロールに属する行は返さない", async () => {
    const { db, rows } = await setupRows();
    // 削除済みのエンドポイント 2 と、後で削除する遷移フロー 1 の診断項目（項目そのものは削除されていない）
    await db.insert(testItems).values([
      { id: 3, domainId: 10, endpointId: 2, perspectiveId: 1 },
      { id: 4, domainId: 10, flowId: 1, perspectiveId: 3 },
    ]);
    await db.insert(authzCells).values({ endpointId: 2, roleId: 1, target: "OWN" });
    await db.update(flows).set({ deleted: true }).where(eq(flows.id, 1));

    // 一覧や詳細の API と同じく、対象が削除済みの診断項目と認可のセルは見えない
    expect((await rows("test-items")).items.map((item) => item.id)).toEqual([1]);
    expect((await rows("authz-cells")).items.map((item) => item.data.endpointId)).toEqual([1]);
  });

  it("診断項目はドメインを指定すると、そのドメインだけを診断観点と ID の順に読む", async () => {
    const { db, sqlite, rows } = await setupRows();
    await db.update(testItems).set({ perspectiveId: 3 }).where(eq(testItems.id, 1));
    await db.insert(testItems).values([
      // 削除済みのエンドポイント 2 の診断項目は返さない
      { id: 3, domainId: 10, endpointId: 2, perspectiveId: 1 },
      { id: 4, domainId: 10, flowId: 1, perspectiveId: 3 },
      { id: 5, domainId: 10, endpointId: 1, perspectiveId: 1 },
      { id: 6, domainId: 20, endpointId: 3, perspectiveId: 1 },
    ]);

    const ids: number[] = [];
    let query = "";
    for (let page = 0; page < 10; page++) {
      const body = await rows("test-items", `?domainId=10&limit=1${query}`);
      ids.push(...body.items.map((item) => item.id));
      if (body.next === null) break;
      query = `&after=${body.next}&afterPerspectiveId=${body.nextPerspectiveId}`;
    }
    expect(ids).toEqual([5, 1, 4]);
    // 返さない行があっても、読んだ最後の行から続きを読ませる
    expect(await rows("test-items", "?domainId=10&limit=1")).toMatchObject({
      items: [],
      next: 3,
      nextPerspectiveId: 1,
    });

    // 削除済みのドメインは、診断項目を読まずに空を返す
    await db.update(domainsTable).set({ deleted: true }).where(eq(domainsTable.id, 10));
    const prepare = vi.spyOn(sqlite, "prepare");
    expect(await rows("test-items", "?domainId=10")).toEqual({ items: [], next: null });
    expect(prepare.mock.calls.some(([source]) => source.includes('"test_items"'))).toBe(false);
  });

  it("ドメインの診断項目は索引の範囲で読み、並べ替えの一時の表を作らない", async () => {
    const { sqlite, rows } = await setupRows();
    const prepare = vi.spyOn(sqlite, "prepare");

    await rows("test-items", "?domainId=10");

    const plans = prepare.mock.calls
      .map(([source]) => source)
      .filter((source) => /from "(test_items|endpoints|flows)"/.test(source))
      .map((source) => explainQueryPlan(sqlite, source));
    // 前のページの診断観点の残りと、その後の診断観点。削除済みのエンドポイントと遷移フローは、ドメインの索引だけを読む
    expect(plans).toEqual([
      [
        "SEARCH test_items USING INDEX test_items_domain_id_deleted_perspective_id_idx (domain_id=? AND deleted=? AND perspective_id=? AND rowid>?)",
      ],
      [
        "SEARCH test_items USING INDEX test_items_domain_id_deleted_perspective_id_idx (domain_id=? AND deleted=? AND perspective_id>?)",
      ],
      [
        "SEARCH endpoints USING COVERING INDEX endpoints_domain_id_deleted_idx (domain_id=? AND deleted=?)",
      ],
      ["SEARCH flows USING COVERING INDEX flows_domain_id_deleted_idx (domain_id=? AND deleted=?)"],
    ]);
  });

  it("domainId は診断項目の API にだけ指定できる", async () => {
    const { send } = await setupRows();
    expect((await send("member", "GET", "/api/sync/endpoints?domainId=10")).status).toBe(400);
  });

  it("domainId を指定した続きの要求は、after と afterPerspectiveId の組を求める", async () => {
    const { send } = await setupRows();
    const status = async (query: string) =>
      (await send("member", "GET", `/api/sync/test-items?${query}`)).status;

    // after だけでは最初のページを返し続けるので、要求を拒否する
    expect(await status("domainId=10&after=1")).toBe(400);
    expect(await status("domainId=10&after=1&afterPerspectiveId=1")).toBe(200);
    expect(await status("domainId=10")).toBe(200);
    expect(await status("after=1")).toBe(200);
  });

  it("スキャン記録のファイルは、ID・名前・大きさだけを返す", async () => {
    const { db, rows } = await setupRows();
    await db.insert(scanRunFiles).values({
      id: 5,
      scanRunId: 1,
      storageKey: "secret-key",
      filename: "result.json",
      size: 12,
      contentType: "application/json",
    });

    expect((await rows("scan-runs")).items[0]?.data.files).toEqual([
      { id: 5, filename: "result.json", size: 12 },
    ]);
  });

  it("診断観点は主キーの範囲で読み、削除フラグの索引で並べ替えない。既定のテンプレートは主キーで引く", async () => {
    const { sqlite, rows } = await setupRows();
    const prepare = vi.spyOn(sqlite, "prepare");

    await rows("perspectives");

    const statement = prepare.mock.calls
      .map(([source]) => source)
      .find((source) => source.includes('from "perspectives"'));
    expect(explainQueryPlan(sqlite, statement ?? "")).toEqual([
      "SEARCH perspectives USING INTEGER PRIMARY KEY (rowid>?)",
      "CORRELATED SCALAR SUBQUERY 1",
      "SEARCH finding_templates USING INTEGER PRIMARY KEY (rowid=?)",
    ]);
  });

  it("after と limit で続きを読める", async () => {
    const { rows } = await setupRows();

    const first = await rows("endpoints", "?limit=1");
    expect(first.items.map((item) => item.id)).toEqual([1]);
    expect(first.next).toBe(1);
    const second = await rows("endpoints", "?limit=1&after=1");
    expect(second.items.map((item) => item.id)).toEqual([3]);
    // ちょうど limit 件を返したページは続きがあるものとし、次のページが空で終わる
    expect(second.next).toBe(3);
    expect(await rows("endpoints", "?limit=1&after=3")).toEqual({ items: [], next: null });
    expect((await rows("endpoints", "?limit=2&after=1")).next).toBeNull();
  });
});
