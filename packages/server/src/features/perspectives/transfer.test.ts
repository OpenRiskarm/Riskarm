import { calculateRiskLevel, type PerspectiveTransfer } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { attributes, domains, findingTemplates, perspectives } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { perspectives as perspectivesRouter } from "./index";

async function setup() {
  const { app, db } = createTestApp({ routes: { "/api/perspectives": perspectivesRouter } });
  await seedUsers(db, [MEMBER, ADMIN]);
  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const exportFile = async (): Promise<PerspectiveTransfer> =>
    readJson(await app.request("/api/perspectives/export", { headers: admin }));
  const importFile = (body: unknown, headers = admin) =>
    app.request("/api/perspectives/import", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return { app, db, member, exportFile, importFile };
}

async function seedSource(db: Awaited<ReturnType<typeof setup>>["db"]) {
  const [a, b] = await db
    .insert(attributes)
    .values([{ name: "移行属性A" }, { name: "移行属性B" }])
    .returning();
  await db.insert(domains).values({ id: 10, name: "対象" });
  await db.insert(findingTemplates).values([
    {
      id: 1,
      title: "XSS",
      severity: "高",
      feasibility: "高",
      reproductionSteps: ["手順1", "手順2"],
      references: [{ title: "WSTG", url: "https://owasp.org/" }],
      attributeIds: [b.id, a.id],
    },
    { id: 2, title: "未検出", notFound: true },
  ]);
  await db.insert(perspectives).values([
    {
      title: "反射型 XSS",
      category: "入力値検証",
      procedure: "<script> を送る",
      appliesToMethods: ["GET"],
      attributeIds: [a.id],
      defaultTemplateId: 1,
      sortOrder: 20,
    },
    { title: "CSRF", sortOrder: 10 },
    { title: "手順飛ばし", target: "FLOW", sortOrder: 30 },
    { title: "ドメイン固有", domainId: 10 },
    { title: "削除済み", deleted: true, deletedAt: "2026-01-01T00:00:00.000Z" },
  ]);
}

describe("GET /api/perspectives/export", () => {
  it("テンプレートは id 順、診断観点はグローバルで削除されていないものを表示順に、属性は名前で返す", async () => {
    const { db, exportFile } = await setup();
    await seedSource(db);
    const file = await exportFile();
    expect(file.version).toBe(1);
    expect(file.templates.map((t) => t.title)).toEqual(["XSS", "未検出"]);
    expect(file.templates[0]).toMatchObject({
      severity: "高",
      feasibility: "高",
      reproductionSteps: ["手順1", "手順2"],
      attributes: ["移行属性B", "移行属性A"],
    });
    expect(file.templates[0]).not.toHaveProperty("id");
    expect(file.templates[0]).not.toHaveProperty("version");
    expect(file.perspectives.map((p) => [p.title, p.target, p.defaultTemplate])).toEqual([
      ["CSRF", "ENDPOINT", null],
      ["反射型 XSS", "ENDPOINT", "XSS"],
      ["手順飛ばし", "FLOW", null],
    ]);
    expect(file.perspectives[1]).toMatchObject({
      procedure: "<script> を送る",
      appliesToMethods: ["GET"],
      attributes: ["移行属性A"],
      sortOrder: 20,
    });
  });

  it("管理者以外は 403", async () => {
    const { app, member, importFile } = await setup();
    expect((await app.request("/api/perspectives/export", { headers: member })).status).toBe(403);
    expect((await importFile({ version: 1, templates: [], perspectives: [] }, member)).status).toBe(
      403,
    );
  });
});

describe("POST /api/perspectives/import", () => {
  it("エクスポートしたファイルを別の DB にインポートすると同じ内容になる", async () => {
    const source = await setup();
    await seedSource(source.db);
    const file = await source.exportFile();

    const target = await setup();
    await target.db.insert(attributes).values([{ name: "移行属性a" }, { name: "移行属性B" }]);
    const res = await target.importFile(file);
    expect(res.status).toBe(201);
    expect(await readJson(res)).toEqual({
      templates: { created: 2, skipped: 0 },
      perspectives: { created: 3, skipped: 0 },
    });
    // 属性名は大文字・小文字を区別せずに照合する
    const imported = await target.exportFile();
    expect(imported.templates[0].attributes).toEqual(["移行属性B", "移行属性a"]);
    expect(imported).toEqual({
      ...file,
      templates: file.templates.map((t, i) => ({
        ...t,
        attributes: imported.templates[i].attributes,
      })),
      perspectives: file.perspectives.map((p, i) => ({
        ...p,
        attributes: imported.perspectives[i].attributes,
      })),
    });
  });

  it("同じタイトルが既にあるもの、ファイル内の先の項目と同じタイトルのものは追加しない", async () => {
    const { db, exportFile, importFile } = await setup();
    await seedSource(db);
    const res = await importFile({
      version: 1,
      templates: [{ title: "XSS" }, { title: "SQLi" }, { title: "SQLi", severity: "高" }],
      perspectives: [
        { title: "CSRF" },
        // 削除済みの診断観点と同じタイトルは追加する（プレビューの重複の判定とそろえる）
        { title: "削除済み" },
        { title: "ドメイン固有", defaultTemplate: "XSS" },
        {
          title: "SQL インジェクション",
          defaultTemplate: "SQLi",
          attributes: ["存在しない属性", "移行属性A", "移行属性a"],
        },
        { title: "SQL インジェクション" },
      ],
    });
    expect(await readJson(res)).toEqual({
      templates: { created: 1, skipped: 2 },
      perspectives: { created: 3, skipped: 2 },
    });
    const file = await exportFile();
    expect(file.templates.map((t) => [t.title, t.severity])).toEqual([
      ["XSS", "高"],
      ["未検出", "その他"],
      ["SQLi", "その他"],
    ]);
    expect(file.perspectives).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: "ドメイン固有", defaultTemplate: "XSS" }),
        // version 1 のファイルで対象の無い診断観点はエンドポイントを対象にする
        expect.objectContaining({ title: "削除済み", target: "ENDPOINT" }),
        expect.objectContaining({
          title: "SQL インジェクション",
          defaultTemplate: "SQLi",
          attributes: ["移行属性A"],
        }),
      ]),
    );
  });

  it("削除済みのテンプレートは書き出さず、インポートでは重複にも既定のテンプレートにも数えない", async () => {
    const { db, exportFile, importFile } = await setup();
    await db.insert(findingTemplates).values({ id: 1, title: "XSS", deleted: true });
    await db.insert(perspectives).values({ title: "反射型 XSS", defaultTemplateId: 1 });
    const exported = await exportFile();
    expect(exported.templates).toEqual([]);
    expect(exported.perspectives).toMatchObject([{ title: "反射型 XSS", defaultTemplate: null }]);

    const res = await importFile({
      version: 1,
      templates: [{ title: "XSS" }],
      perspectives: [{ title: "格納型 XSS", defaultTemplate: "XSS" }],
    });
    expect(await readJson(res)).toEqual({
      templates: { created: 1, skipped: 0 },
      perspectives: { created: 1, skipped: 0 },
    });
    const [created] = await db
      .select()
      .from(findingTemplates)
      .where(eq(findingTemplates.deleted, false));
    const file = await exportFile();
    expect(file.templates.map((t) => t.title)).toEqual(["XSS"]);
    expect(file.perspectives).toContainEqual(
      expect.objectContaining({ title: "格納型 XSS", defaultTemplate: "XSS" }),
    );
    expect(created.id).not.toBe(1);
  });

  it("遷移フロー対象の診断観点は対象メソッドを空にし、対象が違えば同じタイトルでも追加する", async () => {
    const { db, exportFile, importFile } = await setup();
    await seedSource(db);
    const res = await importFile({
      version: 1,
      templates: [],
      perspectives: [
        { title: "CSRF", target: "FLOW", appliesToMethods: ["POST"] },
        { title: "CSRF", target: "FLOW" },
        { title: "手順飛ばし", target: "FLOW" },
      ],
    });
    expect(await readJson(res)).toEqual({
      templates: { created: 0, skipped: 0 },
      perspectives: { created: 1, skipped: 2 },
    });
    expect((await exportFile()).perspectives).toContainEqual(
      expect.objectContaining({ title: "CSRF", target: "FLOW", appliesToMethods: [] }),
    );
  });

  it("リスクレベルは被害度と実現度から導出する", async () => {
    const { db, importFile } = await setup();
    await importFile({
      version: 1,
      templates: [{ title: "XSS", severity: "高", feasibility: "高", riskLevel: "低" }],
      perspectives: [],
    });
    const [template] = await db.select().from(findingTemplates);
    expect(template.riskLevel).toBe(calculateRiskLevel("高", "高"));
  });

  it("形式が違うファイルは 400", async () => {
    const { importFile } = await setup();
    expect((await importFile({ version: 2, templates: [], perspectives: [] })).status).toBe(400);
  });
});
