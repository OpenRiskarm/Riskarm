import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains, findingTemplates, perspectives } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { perspectives as perspectivesRouter } from "./index";

async function setup() {
  const { app, db } = createTestApp({ routes: { "/api/perspectives": perspectivesRouter } });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(findingTemplates).values({ id: 1, title: "XSS" });
  await db.insert(perspectives).values([
    {
      id: 1,
      title: "反射型 XSS",
      category: "入力値検証",
      description: "入力値が出力にそのまま反映されないか",
      procedure: "<script> を含む値を送る",
      remediation: "出力時にエスケープする",
      references: [{ title: "WSTG", url: "https://owasp.org/" }],
      appliesToMethods: ["GET", "POST"],
      attributeIds: [1, 2],
      defaultTemplateId: 1,
      sortOrder: 20,
    },
    { id: 2, title: "CSRF", category: "セッション管理", target: "FLOW", sortOrder: 10 },
    {
      id: 3,
      title: "削除済み診断観点",
      sortOrder: 0,
      deleted: true,
      deletedAt: "2026-01-01T00:00:00.000Z",
    },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { app, db, member, admin, send };
}

const ids = (body: { items: { id: number }[] }) => body.items.map((item) => item.id);

describe("GET /api/perspectives", () => {
  it("未認証は 401", async () => {
    const { app } = await setup();
    expect((await app.request("/api/perspectives")).status).toBe(401);
  });

  it("削除済みを除き表示順に並べ、本文は含めない", async () => {
    const { app, member } = await setup();
    const body = await readJson(await app.request("/api/perspectives", { headers: member }));
    expect(ids(body)).toEqual([2, 1]);
    expect(body.total).toBe(2);
    expect(body.items[1]).toMatchObject({
      appliesToMethods: ["GET", "POST"],
      attributeIds: [1, 2],
      defaultTemplateId: 1,
    });
    expect(body.items[1]).not.toHaveProperty("procedure");
    expect(body.items[1]).not.toHaveProperty("remediation");
  });

  it("q・category・sort で検索と並べ替えができる", async () => {
    const { app, db, member } = await setup();
    const get = async (query: string) =>
      ids(await readJson(await app.request(`/api/perspectives?${query}`, { headers: member })));

    expect(await get("sort=title&order=desc")).toEqual([1, 2]);
    expect(await get(`q=${encodeURIComponent("出力")}`)).toEqual([1]);
    expect(await get(`category=${encodeURIComponent("セッション管理")}`)).toEqual([2]);
    expect(await get("title=csrf")).toEqual([2]);
    // 遷移フロー対象の診断観点は対象メソッドを持たないので、メソッドでは選ばない
    expect(await get("method=GET")).toEqual([1]);
    expect(await get("method=DELETE")).toEqual([]);
    expect(await get("attributeId=2")).toEqual([1]);
    expect(await get("attributeId=3")).toEqual([]);
    expect(await get("target=FLOW")).toEqual([2]);
    expect(await get("target=ENDPOINT")).toEqual([1]);
    // 対象メソッドが空のエンドポイント対象の診断観点はすべてのメソッドに当てはまる
    await db.insert(perspectives).values({ id: 4, title: "全メソッド", sortOrder: 30 });
    expect(await get("method=DELETE")).toEqual([4]);
  });

  it("deleted=only は管理者のみ、削除日時で並べ替えられる", async () => {
    const { app, db, member, admin } = await setup();
    await db.insert(perspectives).values({
      id: 4,
      title: "後で削除した診断観点",
      deleted: true,
      deletedAt: "2026-02-01T00:00:00.000Z",
    });
    expect((await app.request("/api/perspectives?deleted=only", { headers: member })).status).toBe(
      403,
    );
    const res = await app.request("/api/perspectives?deleted=only&sort=deletedAt&order=desc", {
      headers: admin,
    });
    expect(ids(await readJson(res))).toEqual([4, 3]);
    const byId = await app.request("/api/perspectives?deleted=only&sort=id&order=asc", {
      headers: admin,
    });
    expect(ids(await readJson(byId))).toEqual([3, 4]);
  });
});

describe("GET /api/perspectives/options", () => {
  it("有効な診断観点の id・タイトル・分類・対象・対象メソッドを表示順に返す", async () => {
    const { app, member } = await setup();
    const res = await app.request("/api/perspectives/options", { headers: member });
    expect(await readJson(res)).toEqual([
      {
        id: 2,
        label: "CSRF",
        category: "セッション管理",
        target: "FLOW",
        appliesToMethods: [],
        attributeIds: [],
        domainId: null,
      },
      {
        id: 1,
        label: "反射型 XSS",
        category: "入力値検証",
        target: "ENDPOINT",
        appliesToMethods: ["GET", "POST"],
        attributeIds: [1, 2],
        domainId: null,
      },
    ]);
  });
});

describe("診断観点のスコープ（グローバル・ドメイン固有）", () => {
  async function withDomains() {
    const context = await setup();
    await context.db.insert(domains).values([
      { id: 10, name: "対象" },
      { id: 20, name: "別" },
      { id: 30, name: "削除済み", deleted: true },
    ]);
    await context.db.insert(perspectives).values([
      { id: 11, title: "対象固有", domainId: 10, sortOrder: 30 },
      { id: 21, title: "別固有", domainId: 20, sortOrder: 40 },
    ]);
    return context;
  }

  it("作成でドメインと対象を指定でき、更新ではスコープと対象を変えない", async () => {
    const { member, send } = await withDomains();
    const created = await send("POST", "/api/perspectives", member, {
      title: "x",
      domainId: 10,
      target: "FLOW",
    });
    expect(created.status).toBe(201);
    const body = await readJson(created);
    expect(body.domain).toEqual({ id: 10, name: "対象", deleted: false });
    expect(body.target).toBe("FLOW");
    const updated = await readJson(
      await send("PUT", `/api/perspectives/${body.id}`, member, {
        domainId: 20,
        target: "ENDPOINT",
      }),
    );
    expect(updated.domain).toMatchObject({ id: 10 });
    expect(updated.target).toBe("FLOW");
    const global = await send("POST", "/api/perspectives", member, { title: "y" });
    expect((await readJson(global)).domain).toBeNull();
  });

  it("遷移フロー対象の診断観点は、作成と更新で対象メソッドを空にする", async () => {
    const { member, send } = await withDomains();
    const created = await readJson(
      await send("POST", "/api/perspectives", member, {
        title: "x",
        target: "FLOW",
        appliesToMethods: ["GET"],
      }),
    );
    expect(created.appliesToMethods).toEqual([]);
    const updated = await readJson(
      await send("PUT", `/api/perspectives/${created.id}`, member, { appliesToMethods: ["POST"] }),
    );
    expect(updated.appliesToMethods).toEqual([]);
    const endpointTarget = await readJson(
      await send("PUT", "/api/perspectives/1", member, { appliesToMethods: ["POST"] }),
    );
    expect(endpointTarget.appliesToMethods).toEqual(["POST"]);
  });

  it("存在しない・削除済みのドメインは 400", async () => {
    const { member, send } = await withDomains();
    for (const domainId of [999, 30]) {
      const res = await send("POST", "/api/perspectives", member, { title: "x", domainId });
      expect(res.status, String(domainId)).toBe(400);
    }
  });

  it("選択肢はドメインを指定するとグローバルとそのドメイン固有、省略するとグローバルだけ", async () => {
    const { app, member } = await withDomains();
    const optionIds = async (query: string) =>
      (
        (await readJson(
          await app.request(`/api/perspectives/options${query}`, { headers: member }),
        )) as { id: number }[]
      ).map((option) => option.id);
    expect(await optionIds("?domainId=10")).toEqual([2, 1, 11]);
    expect(await optionIds("")).toEqual([2, 1]);
  });

  it("一覧はスコープを返し、ドメインの条件ではグローバルとそのドメイン固有を返す", async () => {
    const { app, member } = await withDomains();
    const list = async (query: string) =>
      readJson(await app.request(`/api/perspectives?${query}`, { headers: member }));
    const all = await list("");
    expect(ids(all)).toEqual([2, 1, 11, 21]);
    expect(all.items[0].domain).toBeNull();
    expect(all.items[2].domain).toEqual({ id: 10, name: "対象", deleted: false });
    expect(ids(await list("domainId=20"))).toEqual([2, 1, 21]);
    expect(ids(await list("domainId=global"))).toEqual([2, 1]);
    expect((await app.request("/api/perspectives?domainId=x", { headers: member })).status).toBe(
      400,
    );
    expect(await list(`domain=${encodeURIComponent("対")}`)).toMatchObject({ total: 3 });
    expect(ids(await list(`domain=${encodeURIComponent("対")}`))).toEqual([2, 1, 11]);
  });

  it("削除されたドメインに固有の診断観点は、一般ユーザーには見えず更新もできない。管理者には見える", async () => {
    const { app, db, member, admin, send } = await withDomains();
    await db.insert(perspectives).values([
      { id: 31, title: "削除済みドメイン固有", category: "削除済みドメインの分類", domainId: 30 },
      {
        id: 32,
        title: "削除済み",
        domainId: 30,
        deleted: true,
        deletedAt: "2026-02-01T00:00:00.000Z",
      },
    ]);
    const get = (path: string, headers: Record<string, string>) =>
      app.request(`/api/perspectives${path}`, { headers });
    const optionIds = async (headers: Record<string, string>) =>
      ((await readJson(await get("/options?domainId=30", headers))) as { id: number }[]).map(
        (option) => option.id,
      );

    expect((await get("/31", member)).status).toBe(404);
    expect((await send("PUT", "/api/perspectives/31", member, { title: "x" })).status).toBe(404);
    expect(ids(await readJson(await get("", member)))).not.toContain(31);
    expect(ids(await readJson(await get("?deleted=only", admin)))).toContain(32);
    expect(await optionIds(member)).toEqual([2, 1]);
    expect(await readJson(await get("/categories", member))).not.toContain(
      "削除済みドメインの分類",
    );

    expect((await get("/31", admin)).status).toBe(200);
    expect((await send("PUT", "/api/perspectives/31", admin, { title: "x" })).status).toBe(200);
    expect(ids(await readJson(await get("", admin)))).toContain(31);
    expect(await optionIds(admin)).toEqual([31, 2, 1]);
    expect(await readJson(await get("/categories", admin))).toContain("削除済みドメインの分類");
  });
});

describe("GET /api/perspectives/categories", () => {
  it("有効な診断観点の空でない分類を重複なく返す", async () => {
    const { app, db, member } = await setup();
    await db.update(perspectives).set({ category: "設定" }).where(eq(perspectives.id, 3));
    await db.insert(perspectives).values([
      { title: "分類なし", category: "" },
      { title: "SQL インジェクション", category: "入力値検証" },
    ]);
    const res = await app.request("/api/perspectives/categories", { headers: member });
    // 表示順 0 の「SQL インジェクション」の分類が先になる
    expect(await readJson(res)).toEqual(["入力値検証", "セッション管理"]);
  });

  it("ドメイン固有の診断観点の分類も含め、診断観点の表示順で最初に現れる順に並べる", async () => {
    const { app, db, member } = await setup();
    await db.insert(domains).values({ id: 10, name: "対象" });
    await db.insert(perspectives).values([
      { title: "先頭", category: "認証", sortOrder: 5, domainId: 10 },
      { title: "後ろ", category: "セッション管理", sortOrder: 30 },
    ]);
    const res = await app.request("/api/perspectives/categories", { headers: member });
    expect(await readJson(res)).toEqual(["認証", "セッション管理", "入力値検証"]);
  });

  it("deleted=only は削除済みの診断観点の分類を返し、管理者だけが取得できる", async () => {
    const { app, db, member, admin } = await setup();
    await db.insert(perspectives).values([
      {
        title: "旧診断観点",
        category: "廃止",
        deleted: true,
        deletedAt: "2026-02-01T00:00:00.000Z",
      },
    ]);
    const path = "/api/perspectives/categories?deleted=only";
    expect((await app.request(path, { headers: member })).status).toBe(403);
    const categories = await readJson(await app.request(path, { headers: admin }));
    expect(categories).toContain("廃止");
    expect(categories).not.toContain("入力値検証");
  });
});

describe("GET /api/perspectives/:id", () => {
  it("本文を含めて返し、削除済みは一般ユーザーには 404", async () => {
    const { app, member, admin } = await setup();
    const res = await app.request("/api/perspectives/1", { headers: member });
    expect(await readJson(res)).toMatchObject({
      procedure: "<script> を含む値を送る",
      remediation: "出力時にエスケープする",
      references: [{ title: "WSTG", url: "https://owasp.org/" }],
    });
    expect((await app.request("/api/perspectives/3", { headers: member })).status).toBe(404);
    expect((await app.request("/api/perspectives/3", { headers: admin })).status).toBe(200);
  });
});

describe("POST /api/perspectives", () => {
  it("旧形式の参考文献を変換し、メソッドを大文字にして重複を除き、存在しない属性の id を除く", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/perspectives", member, {
      title: "SSRF",
      references: ["https://cwe.mitre.org/data/definitions/918.html"],
      appliesToMethods: ["get", "POST", "GET"],
      attributeIds: [3, 999, 1, 3],
    });
    expect(res.status).toBe(201);
    expect(await readJson(res)).toMatchObject({
      title: "SSRF",
      category: "",
      remediation: "",
      references: [
        {
          title: "https://cwe.mitre.org/data/definitions/918.html",
          url: "https://cwe.mitre.org/data/definitions/918.html",
        },
      ],
      appliesToMethods: ["GET", "POST"],
      attributeIds: [3, 1],
      defaultTemplateId: null,
      deleted: false,
    });
  });

  it("存在しないテンプレートは 400", async () => {
    const { member, send } = await setup();
    const res = await send("POST", "/api/perspectives", member, {
      title: "x",
      defaultTemplateId: 999,
    });
    expect(res.status).toBe(400);
    expect((await readJson(res)).error).toBe("既定のテンプレートが見つかりません");
  });
});

describe("PUT /api/perspectives/:id", () => {
  it("省略したフィールドは現在値を保つ", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/perspectives/1", member, { title: "XSS（反射型）" });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toMatchObject({
      title: "XSS（反射型）",
      category: "入力値検証",
      remediation: "出力時にエスケープする",
      appliesToMethods: ["GET", "POST"],
    });
  });

  it("削除済みなどで存在しない属性の id は保存しない", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/perspectives/1", member, { attributeIds: [999, 2] });
    expect(await readJson(res)).toMatchObject({ attributeIds: [2] });
  });

  it("対策方法を更新できる", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/perspectives/1", member, { remediation: "CSP を設定する" });
    expect(await readJson(res)).toMatchObject({ remediation: "CSP を設定する" });
  });

  it("一般ユーザーは削除済みを更新できず、存在しなければ 404", async () => {
    const { member, send } = await setup();
    expect((await send("PUT", "/api/perspectives/3", member, { title: "x" })).status).toBe(404);
    expect((await send("PUT", "/api/perspectives/999", member, { title: "x" })).status).toBe(404);
  });
});

describe("DELETE / restore", () => {
  it("管理者だけが論理削除と復元をできる", async () => {
    const { member, admin, send, db } = await setup();
    expect((await send("DELETE", "/api/perspectives/1", member)).status).toBe(403);
    expect((await send("PUT", "/api/perspectives/3/restore", member)).status).toBe(403);

    expect((await send("DELETE", "/api/perspectives/1", admin)).status).toBe(200);
    const [deleted] = await db.select().from(perspectives).where(eq(perspectives.id, 1));
    expect(deleted.deleted).toBe(true);
    expect(deleted.deletedAt).not.toBeNull();

    const restored = await send("PUT", "/api/perspectives/1/restore", admin);
    expect(await readJson(restored)).toMatchObject({ id: 1, deleted: false, deletedAt: null });
  });

  it("テンプレートを物理削除すると既定のテンプレートは未設定になる", async () => {
    const { db } = await setup();
    await db.delete(findingTemplates).where(eq(findingTemplates.id, 1));
    const [row] = await db.select().from(perspectives).where(eq(perspectives.id, 1));
    expect(row.defaultTemplateId).toBeNull();
  });

  it("既定のテンプレートが削除済みなら未設定として返し、復元すれば戻る。削除済みのテンプレートは設定できない", async () => {
    const { db, member, send } = await setup();
    const setTemplateDeleted = (deleted: boolean) =>
      db.update(findingTemplates).set({ deleted }).where(eq(findingTemplates.id, 1));
    const defaultTemplateIds = async () => ({
      detail: (await readJson(await send("GET", "/api/perspectives/1", member))).defaultTemplateId,
      list: (await readJson(await send("GET", "/api/perspectives", member))).items.find(
        (p: { id: number }) => p.id === 1,
      ).defaultTemplateId,
    });

    await setTemplateDeleted(true);
    expect(await defaultTemplateIds()).toEqual({ detail: null, list: null });
    const create = await send("POST", "/api/perspectives", member, {
      title: "x",
      defaultTemplateId: 1,
    });
    expect(create.status).toBe(400);
    const update = await send("PUT", "/api/perspectives/2", member, { defaultTemplateId: 1 });
    expect(update.status).toBe(400);
    // 画面で編集すると未設定として読んだ値がそのまま送られるので、ほかの項目の編集で紐づけを消さない
    const edit = await send("PUT", "/api/perspectives/1", member, {
      title: "反射型 XSS（編集）",
      defaultTemplateId: null,
    });
    expect(await readJson(edit)).toMatchObject({ defaultTemplateId: null });

    await setTemplateDeleted(false);
    expect(await defaultTemplateIds()).toEqual({ detail: 1, list: 1 });
    // 削除されていないテンプレートは未設定にできる
    await send("PUT", "/api/perspectives/1", member, { defaultTemplateId: null });
    expect(await defaultTemplateIds()).toEqual({ detail: null, list: null });
  });
});
