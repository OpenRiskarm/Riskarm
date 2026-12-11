import { riskLevelValues, templateListResponseSchema } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { findingTemplates } from "../../db/schema";
import {
  createMockNotifications,
  createTestApp,
  getAuthHeader,
  readJson,
} from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { templates as templatesRouter } from "./index";

async function createTemplatesTestApp() {
  const mockNotifications = createMockNotifications();
  const { app, db, sqlite } = createTestApp({
    routes: {
      "/api/templates": templatesRouter,
    },
    notifications: mockNotifications,
  });
  await seedUsers(db, [
    {
      id: 1,
      username: "member",
      isAdmin: false,
    },
    {
      id: 2,
      username: "admin1",
      isAdmin: true,
    },
  ]);

  await db.insert(findingTemplates).values([
    {
      id: 1,
      title: "SQL Injection Template",
      severity: "高",
      feasibility: "高",
      riskLevel: "緊急",
      severityReason: "DBが改ざんされる恐れ",
      feasibilityReason: "ツールで容易に実行可能",
      description: "SQLインジェクション脆弱性です",
      reproductionSteps: ["1. URLに ' OR '1'='1 を指定する"],
      solutions: "プレースホルダを使用してください",
      otherRemarks: "特になし",
      references: [{ title: "OWASP Top 10", url: "https://owasp.org/", publisher: "OWASP" }],
      notFound: false,
    },
    {
      id: 2,
      title: "NotFound Finding Template",
      severity: "その他",
      feasibility: "不可",
      riskLevel: "その他",
      severityReason: "",
      feasibilityReason: "",
      description: "脆弱性は検出されませんでした",
      reproductionSteps: [""],
      solutions: "",
      otherRemarks: "",
      references: [],
      notFound: true,
      category: "入力値検証",
      attributeIds: [1],
    },
  ]);

  return { app, db, sqlite, mockNotifications };
}

describe("Templates API", () => {
  describe("GET /api/templates", () => {
    it("returns 401 when not authenticated", async () => {
      const { app } = await createTemplatesTestApp();
      const res = await app.request("/api/templates");
      expect(res.status).toBe(401);
    });

    it("本文を除いた一覧を返し、危険度は定義順で未検出用を末尾に並べる", async () => {
      const { app, db } = await createTemplatesTestApp();
      await db.insert(findingTemplates).values({ id: 3, title: "CSRF", riskLevel: "中" });
      const authHeader = await getAuthHeader(MEMBER);
      const list = async (query: string) =>
        templateListResponseSchema.parse(
          await readJson(
            await app.request(`/api/templates?${query}`, {
              headers: { Authorization: authHeader },
            }),
          ),
        );

      const byTitle = await list("");
      expect(byTitle.items.map((t) => t.id)).toEqual([3, 2, 1]);
      expect(byTitle.items[0]).not.toHaveProperty("description");
      expect((await list("sort=riskLevel")).items.map((t) => t.id)).toEqual([1, 3, 2]);
      expect((await list("sort=riskLevel&order=desc")).items.map((t) => t.id)).toEqual([2, 3, 1]);
      expect((await list("q=sql")).items.map((t) => t.id)).toEqual([1]);
      expect((await list("title=csrf")).items.map((t) => t.id)).toEqual([3]);
      expect((await list("attributeId=1")).items.map((t) => t.id)).toEqual([2]);
      expect(
        (await list(`category=${encodeURIComponent("入力値検証")}`)).items.map((t) => t.id),
      ).toEqual([2]);
      expect((await list(`riskLevel=${encodeURIComponent("中")}`)).items.map((t) => t.id)).toEqual([
        3,
      ]);
    });
  });

  describe("GET /api/templates/options", () => {
    it("題名のラベルと、分類・属性・危険度・未検出用かどうかを、分類と題名の順（分類が空のものは末尾）に返す", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);
      const res = await app.request("/api/templates/options", {
        headers: { Authorization: authHeader },
      });
      expect(await readJson(res)).toEqual([
        {
          id: 2,
          label: "NotFound Finding Template",
          category: "入力値検証",
          attributeIds: [1],
          riskLevel: "その他",
          notFound: true,
        },
        {
          id: 1,
          label: "SQL Injection Template",
          category: "",
          attributeIds: [],
          riskLevel: "緊急",
          notFound: false,
        },
      ]);
    });
  });

  describe("GET /api/templates/categories", () => {
    it("空でない分類を重複なく名前の順に返し、deleted=only は削除済みのテンプレートの分類を管理者にだけ返す", async () => {
      const { app, db } = await createTemplatesTestApp();
      const deletedAt = "2026-02-01T00:00:00.000Z";
      await db.insert(findingTemplates).values([
        { title: "同じ分類", category: "入力値検証" },
        { title: "認証", category: "認証" },
        { title: "削除済み", category: "廃止", deleted: true, deletedAt },
        { title: "削除済みの同じ分類", category: "廃止", deleted: true, deletedAt },
        { title: "削除済みの分類なし", category: "", deleted: true, deletedAt },
      ]);
      const get = async (path: string, user: typeof ADMIN | typeof MEMBER) =>
        app.request(`/api/templates/categories${path}`, {
          headers: { Authorization: await getAuthHeader(user) },
        });

      expect(await readJson(await get("", MEMBER))).toEqual(["入力値検証", "認証"]);
      expect((await get("?deleted=only", MEMBER)).status).toBe(403);
      expect(await readJson(await get("?deleted=only", ADMIN))).toEqual(["廃止"]);
    });
  });

  describe("GET /api/templates/:id", () => {
    it("returns 401 when not authenticated", async () => {
      const { app } = await createTemplatesTestApp();
      const res = await app.request("/api/templates/1");
      expect(res.status).toBe(401);
    });

    it("returns template detail for authenticated member", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/1", {
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.id).toBe(1);
      expect(data.title).toBe("SQL Injection Template");
      expect(data).not.toHaveProperty("locations");
    });

    it("returns 404 for non-existent template", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/999", {
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(404);
      const data = await readJson(res);
      expect(data.error).toBe("テンプレートが見つかりません");
    });
  });

  describe("未検出テンプレート", () => {
    it("riskLevel は enum の値を保つ（画面へ enum 外の値を出さない）", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/2", { headers: { Authorization: authHeader } });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.notFound).toBe(true);
      expect(riskLevelValues).toContain(data.riskLevel);
    });
  });

  describe("POST /api/templates", () => {
    it("returns 401 when not authenticated", async () => {
      const { app } = await createTemplatesTestApp();
      const res = await app.request("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New Template" }),
      });
      expect(res.status).toBe(401);
    });

    it("allows authenticated member to create a template with automatic riskLevel calculation and Discord notification", async () => {
      const { app, mockNotifications } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates", {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "XSS Template",
          severity: "中",
          feasibility: "高",
          severityReason: "Cookie窃取の可能性",
          feasibilityReason: "反射型XSS",
          description: "クロスサイトスクリプティングです",
          reproductionSteps: ["<script>alert(1)</script> を送信"],
          solutions: "HTMLエスケープを行ってください",
          otherRemarks: "",
          references: [],
          notFound: false,
        }),
      });

      expect(res.status).toBe(201);
      const data = await readJson(res);
      expect(data.id).toBeDefined();
      expect(data.title).toBe("XSS Template");
      expect(data.riskLevel).toBe("高");

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "template.created",
          actor: "member",
          template: expect.objectContaining({ title: "XSS Template" }),
        }),
      );
    });

    it("returns 400 when title is missing or empty", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates", {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "   ",
        }),
      });

      expect(res.status).toBe(400);
    });

    it("notFound でも入力内容を初期化しない", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates", {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Not Found Item",
          notFound: true,
          severity: "高",
          feasibility: "高",
          severityReason: "保持されるべき理由",
          feasibilityReason: "保持されるべき理由",
          description: "脆弱性なし",
          reproductionSteps: ["手順"],
          solutions: "",
          otherRemarks: "",
          references: [],
        }),
      });

      expect(res.status).toBe(201);
      const data = await readJson(res);
      expect(data.notFound).toBe(true);
      // notFound を切り替えて戻したときに入力済みの内容が消えてはならない
      expect(data.severity).toBe("高");
      expect(data.feasibility).toBe("高");
      expect(data.riskLevel).toBe("緊急");
      expect(data.severityReason).toBe("保持されるべき理由");
      expect(data.feasibilityReason).toBe("保持されるべき理由");
      expect(data.reproductionSteps).toEqual(["手順"]);
    });
  });

  describe("PUT /api/templates/:id", () => {
    it("returns 401 when not authenticated", async () => {
      const { app } = await createTemplatesTestApp();
      const res = await app.request("/api/templates/1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Updated" }),
      });
      expect(res.status).toBe(401);
    });

    it("allows authenticated member to update template and recalculates riskLevel", async () => {
      const { app, mockNotifications } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/1", {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Updated SQL Injection",
          severity: "中",
          feasibility: "低",
          severityReason: "影響範囲限定",
          feasibilityReason: "多要素認証あり",
          description: "更新された説明",
          reproductionSteps: [""],
          solutions: "",
          otherRemarks: "",
          references: [],
          notFound: false,
        }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.id).toBe(1);
      expect(data.title).toBe("Updated SQL Injection");
      expect(data.riskLevel).toBe("低");

      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "template.updated",
          actor: "member",
          template: expect.objectContaining({ title: "Updated SQL Injection" }),
        }),
      );
    });

    it("省略したフィールドは現在値を保つ（部分更新）", async () => {
      // 全フィールドに .default() を置くと、title だけの更新で他が全消去される
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/1", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "タイトルだけ変更" }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.title).toBe("タイトルだけ変更");
      expect(data.severity).toBe("高");
      expect(data.feasibility).toBe("高");
      expect(data.riskLevel).toBe("緊急");
      expect(data.description).toBe("SQLインジェクション脆弱性です");
    });

    it("属性は省略すると現在値を保ち、存在しない id を除いて保存する", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);
      const put = (body: object) =>
        app.request("/api/templates/2", {
          method: "PUT",
          headers: { Authorization: authHeader, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

      expect(await readJson(await put({ title: "題名だけ変更" }))).toMatchObject({
        attributeIds: [1],
      });
      expect(await readJson(await put({ attributeIds: [999, 1] }))).toMatchObject({
        attributeIds: [1],
      });
    });

    it("属性を省略した変更は、読んでから書くまでの間に属性の削除で外れた id を書き戻さない", async () => {
      const { app, sqlite } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);
      // UPDATE の直前に、別の要求の属性の削除が同じ行から id を外したことにする
      const prepare = sqlite.prepare.bind(sqlite);
      vi.spyOn(sqlite, "prepare").mockImplementation((source: string) => {
        if (source.startsWith('update "finding_templates"')) {
          sqlite.exec("UPDATE finding_templates SET attribute_ids = '[]' WHERE id = 2");
        }
        return prepare(source);
      });

      const res = await app.request("/api/templates/2", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "題名だけ変更" }),
      });
      expect(await readJson(res)).toMatchObject({ title: "題名だけ変更", attributeIds: [] });
    });

    it("notFound を立てても他の入力内容を破壊しない", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/1", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ notFound: true }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.notFound).toBe(true);
      // 戻したときに復元できるよう、入力済みの内容は保持する
      expect(data.severity).toBe("高");
    });

    it("returns 404 when updating non-existent template", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/999", {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Non-existent",
          severity: "高",
          feasibility: "高",
        }),
      });

      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/templates/:id", () => {
    it("returns 401 when not authenticated", async () => {
      const { app } = await createTemplatesTestApp();
      const res = await app.request("/api/templates/1", {
        method: "DELETE",
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 when non-admin member attempts to delete", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/1", {
        method: "DELETE",
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(403);
    });

    it("管理者は論理削除でき、通知する。削除済みは一覧・選択肢に出ず、取得は管理者だけ、更新は 404", async () => {
      const { app, db, mockNotifications } = await createTemplatesTestApp();
      const admin = { Authorization: await getAuthHeader(ADMIN) };
      const member = { Authorization: await getAuthHeader(MEMBER) };

      const res = await app.request("/api/templates/1", { method: "DELETE", headers: admin });
      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual({ success: true, id: 1 });
      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "template.deleted",
          actor: "admin1",
          template: expect.objectContaining({ title: "SQL Injection Template" }),
        }),
      );

      const [row] = await db.select().from(findingTemplates).where(eq(findingTemplates.id, 1));
      expect(row).toMatchObject({ deleted: true, version: 2 });
      expect(row.deletedAt).not.toBeNull();

      const ids = async (path: string, headers: Record<string, string>) => {
        const body = await readJson<{ items?: { id: number }[] } | { id: number }[]>(
          await app.request(path, { headers }),
        );
        return (Array.isArray(body) ? body : (body.items ?? [])).map((t) => t.id);
      };
      expect(await ids("/api/templates", member)).toEqual([2]);
      expect(await ids("/api/templates/options", member)).toEqual([2]);
      expect(await ids("/api/templates?deleted=only", admin)).toEqual([1]);
      expect((await app.request("/api/templates?deleted=only", { headers: member })).status).toBe(
        403,
      );

      expect((await app.request("/api/templates/1", { headers: member })).status).toBe(404);
      expect((await app.request("/api/templates/1/revisions", { headers: member })).status).toBe(
        404,
      );
      const detail = await app.request("/api/templates/1", { headers: admin });
      expect(await readJson(detail)).toMatchObject({ id: 1, deleted: true });
      const update = await app.request("/api/templates/1", {
        method: "PUT",
        headers: { ...admin, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "x" }),
      });
      expect(update.status).toBe(404);

      // 他の論理削除と同じく冪等
      expect(
        (await app.request("/api/templates/1", { method: "DELETE", headers: admin })).status,
      ).toBe(200);
    });

    it("管理者だけが復元でき、復元を通知する", async () => {
      const { app, mockNotifications } = await createTemplatesTestApp();
      const admin = { Authorization: await getAuthHeader(ADMIN) };
      const member = { Authorization: await getAuthHeader(MEMBER) };
      await app.request("/api/templates/1", { method: "DELETE", headers: admin });

      const restore = (headers: Record<string, string>, id = 1) =>
        app.request(`/api/templates/${id}/restore`, { method: "PUT", headers });
      expect((await restore(member)).status).toBe(403);
      const res = await restore(admin);
      expect(res.status).toBe(200);
      expect(await readJson(res)).toMatchObject({ id: 1, deleted: false, deletedAt: null });
      expect(mockNotifications.events).toContainEqual(
        expect.objectContaining({
          kind: "template.restored",
          template: { id: 1, title: "SQL Injection Template" },
        }),
      );
      // 他の論理削除と同じく冪等で、存在しないテンプレートだけ 404
      expect((await restore(admin)).status).toBe(200);
      expect((await restore(admin, 999)).status).toBe(404);
    });

    it("returns 404 when admin deletes non-existent template", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      const res = await app.request("/api/templates/999", {
        method: "DELETE",
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(404);
    });
  });

  describe("参考文献", () => {
    it("旧形式（URL 文字列）で保存された参考文献を構造化して返す", async () => {
      const { app, sqlite } = await createTemplatesTestApp();
      sqlite
        .prepare('UPDATE finding_templates SET "references" = ? WHERE id = 1')
        .run(JSON.stringify(["https://cwe.mitre.org/data/definitions/89.html", ""]));
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/1", { headers: { Authorization: authHeader } });

      expect((await readJson(res)).references).toEqual([
        {
          title: "https://cwe.mitre.org/data/definitions/89.html",
          url: "https://cwe.mitre.org/data/definitions/89.html",
        },
      ]);
    });

    it("http(s) 以外の URL は 400", async () => {
      const { app } = await createTemplatesTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/templates/1", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ references: [{ title: "x", url: "javascript:alert(1)" }] }),
      });

      expect(res.status).toBe(400);
    });
  });
});
