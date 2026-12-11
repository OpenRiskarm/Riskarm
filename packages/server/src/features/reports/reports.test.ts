import { domainReportResponseSchema, findingReportResponseSchema } from "@riskarm/shared";
import { describe, expect, it, vi } from "vitest";
import {
  authzCells,
  domainRoles,
  domains,
  endpoints,
  findingFlows,
  findingLocations,
  findings,
  flowSteps,
  flows,
  perspectives,
  settings,
  testItems,
} from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { DOMAIN_NOT_FOUND } from "../domains/query";
import { FINDING_NOT_FOUND } from "../findings/query";
import { reports as reportsRouter } from "./index";

async function createReportsTestApp() {
  const { app, db, sqlite } = createTestApp({
    routes: {
      "/api/reports": reportsRouter,
    },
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

  return { app, db, sqlite };
}

describe("Reports Feature Backend", () => {
  describe("GET /api/reports/domains/:domainId", () => {
    it("returns 401 when unauthenticated", async () => {
      const { app } = await createReportsTestApp();
      const res = await app.request("/api/reports/domains/1");
      expect(res.status).toBe(401);
    });

    it("returns 404 when domain does not exist", async () => {
      const { app } = await createReportsTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/reports/domains/999", {
        headers: { Authorization: authHeader },
      });
      expect(res.status).toBe(404);
      expect(await readJson(res)).toEqual({ error: DOMAIN_NOT_FOUND });
    });

    it("returns 404 for member when domain is soft-deleted, but 200 for admin", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({
        id: 10,
        name: "Deleted Domain",
        deleted: true,
      });

      const memberHeader = await getAuthHeader(MEMBER);
      const memberRes = await app.request("/api/reports/domains/10", {
        headers: { Authorization: memberHeader },
      });
      expect(memberRes.status).toBe(404);

      const adminHeader = await getAuthHeader(ADMIN);
      const adminRes = await app.request("/api/reports/domains/10", {
        headers: { Authorization: adminHeader },
      });
      expect(adminRes.status).toBe(200);
    });

    it("returns domain report with deterministic sorting and excludes deleted findings", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({
        id: 1,
        name: "Example Target",
        description: "テスト対象",
        url: "https://example.com",
        startDate: "2026-09-01",
        endDate: "2026-09-10",
        surveyItems: ["Web診断", "ネットワーク診断"],
      });

      await db.insert(settings).values({
        id: 1,
        reportTitle: "報告書_{{domain.name}}_{{domain.startDate}}",
        notFoundPrefix: "[未検出]",
      });

      // 所見を複数登録（優先度順序と論理削除のテスト用）
      await db.insert(findings).values([
        {
          id: 1,
          domainId: 1,
          title: "低リスク所見",
          notFound: false,
          riskLevel: "低",
          severity: "低",
          feasibility: "低",
          deleted: false,
        },
        {
          id: 2,
          domainId: 1,
          title: "緊急リスク所見",
          notFound: false,
          riskLevel: "緊急",
          severity: "重大",
          feasibility: "高",
          deleted: false,
        },
        {
          id: 3,
          domainId: 1,
          title: "未検出所見（高リスク相当でも末尾）",
          notFound: true,
          riskLevel: "高",
          severity: "高",
          feasibility: "高",
          deleted: false,
        },
        {
          id: 4,
          domainId: 1,
          title: "高リスク所見 A (id: 4)",
          notFound: false,
          riskLevel: "高",
          severity: "高",
          feasibility: "高",
          deleted: false,
        },
        {
          id: 5,
          domainId: 1,
          title: "高リスク所見 B (id: 5, severity低)",
          notFound: false,
          riskLevel: "高",
          severity: "中",
          feasibility: "高",
          deleted: false,
        },
        {
          id: 6,
          domainId: 1,
          title: "削除済み所見（レポートから除外されるべき）",
          notFound: false,
          riskLevel: "緊急",
          deleted: true,
        },
      ]);

      const authHeader = await getAuthHeader(MEMBER);
      const res = await app.request("/api/reports/domains/1", {
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);

      expect(data.title).toBe("報告書_Example Target_2026-09-01");
      expect(data.domain.name).toBe("Example Target");
      expect(data.domain.surveyItems).toEqual(["Web診断", "ネットワーク診断"]);

      // 危険度 → 被害度の順。未検出は危険度に関わらず末尾
      const findingIds = data.findings.map((f: { id: number }) => f.id);
      expect(findingIds).toEqual([2, 4, 5, 1, 3]);

      expect(findingIds).not.toContain(6);
    });

    it("各 Finding の発生箇所を並び順で返す（オリジンが空ならドメインの URL のオリジン）", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "D", url: "https://example.com/app" });
      await db.insert(endpoints).values([
        { id: 1, domainId: 1, method: "GET", path: "/search" },
        { id: 2, domainId: 1, origin: "https://api.example.com", method: "POST", path: "/login" },
      ]);
      await db.insert(findings).values([
        { id: 1, domainId: 1, title: "a" },
        { id: 2, domainId: 1, title: "b" },
      ]);
      await db.insert(findingLocations).values([
        { findingId: 1, endpointId: 1, parameter: "q", sortOrder: 1 },
        { findingId: 1, endpointId: 2, parameter: "user", sortOrder: 0 },
      ]);

      const authHeader = await getAuthHeader(MEMBER);
      const data = domainReportResponseSchema.parse(
        await readJson(
          await app.request("/api/reports/domains/1", { headers: { Authorization: authHeader } }),
        ),
      );

      const byId = new Map(data.findings.map((f) => [f.id, f.locations]));
      expect(byId.get(1)).toEqual([
        {
          endpointId: 2,
          method: "POST",
          origin: "https://api.example.com",
          path: "/login",
          parameter: "user",
          role: null,
        },
        {
          endpointId: 1,
          method: "GET",
          origin: "https://example.com",
          path: "/search",
          parameter: "q",
          role: null,
        },
      ]);
      expect(byId.get(2)).toEqual([]);
    });

    it("付録に診断範囲・実施結果・認可マトリクスを含め、削除済みの行は除く", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values([
        { id: 1, name: "対象", url: "https://Example.com:443/app" },
        { id: 2, name: "別ドメイン" },
      ]);
      await db.insert(endpoints).values([
        { id: 1, domainId: 1, method: "POST", path: "/users", origin: "https://api.example.com" },
        { id: 2, domainId: 1, method: "GET", path: "/users" },
        { id: 3, domainId: 1, method: "GET", path: "/deleted", deleted: true },
        { id: 4, domainId: 2, method: "GET", path: "/other" },
      ]);
      await db.insert(perspectives).values([
        { id: 1, title: "XSS", sortOrder: 2 },
        { id: 2, title: "SQLi", sortOrder: 1 },
        { id: 3, title: "削除済み診断観点", deleted: true },
      ]);
      await db.insert(testItems).values([
        { domainId: 1, endpointId: 2, perspectiveId: 1, progress: "COMPLETED", result: "PASSED" },
        { domainId: 1, endpointId: 2, perspectiveId: 2, progress: "WIP", result: "SUSPICIOUS" },
        { domainId: 1, endpointId: 2, perspectiveId: 3, progress: "COMPLETED" },
        { domainId: 1, endpointId: 1, perspectiveId: 1, deleted: true },
        { domainId: 1, endpointId: 3, perspectiveId: 1 },
        { domainId: 2, endpointId: 4, perspectiveId: 1 },
      ]);
      await db.insert(domainRoles).values([
        { id: 1, domainId: 1, name: "管理者", sortOrder: 1 },
        { id: 2, domainId: 1, name: "一般", sortOrder: 0 },
        { id: 3, domainId: 1, name: "削除済みロール", deleted: true },
      ]);
      await db.insert(authzCells).values([
        { endpointId: 2, roleId: 2, expected: "DENY", actual: "ALLOW", note: "メモ" },
        { endpointId: 2, roleId: 3, expected: "ALLOW" },
        { endpointId: 3, roleId: 2, expected: "ALLOW" },
      ]);

      const res = await app.request("/api/reports/domains/1", {
        headers: {
          Authorization: await getAuthHeader(MEMBER),
        },
      });
      expect(res.status).toBe(200);
      const { appendix } = domainReportResponseSchema.parse(await readJson(res));

      const zero = { NOT_STARTED: 0, WIP: 0, COMPLETED: 0, BLOCKED: 0, SKIPPED: 0 };
      const getUsers = { id: 2, method: "GET", origin: "https://example.com", path: "/users" };
      const postUsers = {
        id: 1,
        method: "POST",
        origin: "https://api.example.com",
        path: "/users",
      };
      expect(appendix?.scope).toEqual([
        { ...getUsers, progressCounts: { ...zero, COMPLETED: 1, WIP: 1 } },
        { ...postUsers, progressCounts: zero },
      ]);
      expect(appendix?.testResults).toEqual([
        {
          endpointId: 2,
          items: [
            { perspectiveTitle: "SQLi", progress: "WIP", result: "SUSPICIOUS" },
            { perspectiveTitle: "XSS", progress: "COMPLETED", result: "PASSED" },
          ],
        },
      ]);
      expect(appendix?.authz).toEqual({
        roles: [
          { id: 2, name: "一般" },
          { id: 1, name: "管理者" },
        ],
        endpoints: [getUsers, postUsers],
        cells: [{ endpointId: 2, roleId: 2, target: "OWN", expected: "DENY", actual: "ALLOW" }],
        splitEndpointIds: [],
      });
    });

    it("遷移フローを含める構成なら、付録に削除されていない遷移フローのステップと結果を載せ、Finding には紐づけた遷移フローの名前を載せる", async () => {
      const { app, db, sqlite } = await createReportsTestApp();
      await db.insert(domains).values([
        {
          id: 1,
          name: "対象",
          url: "https://example.com/app",
          reportSections: [
            { kind: "summary" },
            { kind: "findings" },
            { kind: "appendix", enabled: true, flows: true },
          ],
        },
        { id: 2, name: "別ドメイン" },
      ]);
      await db.insert(endpoints).values([
        { id: 1, domainId: 1, method: "POST", path: "/cart" },
        { id: 2, domainId: 1, method: "POST", path: "/old", deleted: true },
      ]);
      await db.insert(domainRoles).values({ id: 1, domainId: 1, name: "一般", deleted: true });
      await db.insert(flows).values([
        { id: 1, domainId: 1, name: "購入" },
        { id: 2, domainId: 1, name: "削除済みのフロー", deleted: true },
        { id: 3, domainId: 1, name: "ステップの無いフロー" },
        { id: 4, domainId: 2, name: "別ドメインのフロー" },
      ]);
      await db.insert(flowSteps).values([
        { flowId: 1, sortOrder: 1, content: "メールを受信する" },
        { flowId: 1, sortOrder: 0, content: "カートに入れる", endpointId: 1, roleId: 1 },
        { flowId: 1, sortOrder: 2, content: "", endpointId: 2 },
        { flowId: 2, sortOrder: 0, content: "載せない" },
      ]);
      await db.insert(perspectives).values([
        { id: 1, title: "リプレイ", sortOrder: 2, target: "FLOW" },
        { id: 2, title: "手順飛ばし", sortOrder: 1, target: "FLOW" },
      ]);
      await db.insert(testItems).values([
        { domainId: 1, flowId: 1, perspectiveId: 1, progress: "COMPLETED", result: "PASSED" },
        { domainId: 1, flowId: 1, perspectiveId: 2, progress: "WIP", result: "VULNERABLE" },
        { domainId: 1, flowId: 2, perspectiveId: 1 },
      ]);
      await db.insert(findings).values([
        { id: 1, domainId: 1, title: "手順飛ばし" },
        { id: 2, domainId: 1, title: "紐づけ無し" },
        { id: 3, domainId: 1, title: "削除済み", deleted: true },
      ]);
      await db.insert(findingFlows).values([
        { findingId: 1, flowId: 2, sortOrder: 0 },
        { findingId: 1, flowId: 1, sortOrder: 1 },
        { findingId: 3, flowId: 1, sortOrder: 0 },
      ]);
      const statements: string[] = [];
      const prepare = sqlite.prepare.bind(sqlite);
      vi.spyOn(sqlite, "prepare").mockImplementation((statement: string) => {
        statements.push(statement);
        return prepare(statement);
      });

      const res = await app.request("/api/reports/domains/1", {
        headers: { Authorization: await getAuthHeader(MEMBER) },
      });
      expect(res.status).toBe(200);
      const report = domainReportResponseSchema.parse(await readJson(res));

      expect(report.appendix?.flows).toEqual([
        {
          id: 1,
          name: "購入",
          steps: [
            {
              content: "カートに入れる",
              endpoint: {
                id: 1,
                method: "POST",
                origin: "https://example.com",
                path: "/cart",
                deleted: false,
              },
              role: { id: 1, name: "一般", deleted: true },
            },
            { content: "メールを受信する", endpoint: null, role: null },
            {
              content: "",
              endpoint: {
                id: 2,
                method: "POST",
                origin: "https://example.com",
                path: "/old",
                deleted: true,
              },
              role: null,
            },
          ],
          items: [
            { perspectiveTitle: "手順飛ばし", progress: "WIP", result: "VULNERABLE" },
            { perspectiveTitle: "リプレイ", progress: "COMPLETED", result: "PASSED" },
          ],
        },
        { id: 3, name: "ステップの無いフロー", steps: [], items: [] },
      ]);
      // 発生箇所のエンドポイントと同じく、削除された遷移フローも紐づけた順に載せる
      expect(report.findings.map(({ id, flows }) => ({ id, flows }))).toEqual([
        {
          id: 1,
          flows: [
            { id: 2, name: "削除済みのフロー" },
            { id: 1, name: "購入" },
          ],
        },
        { id: 2, flows: [] },
      ]);
      // 付録と Finding のブロックで読み直さない
      const reads = (table: string) =>
        statements.filter((statement) => new RegExp(`from "${table}"`, "i").test(statement));
      expect(reads("flow_steps")).toHaveLength(1);
      expect(reads("finding_flows")).toHaveLength(1);
      expect(reads("flows")).toHaveLength(1);
    });

    it("遷移フローを含めない構成（既定）では、遷移フローを読まず、付録にも Finding にも載せない", async () => {
      const { app, db, sqlite } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "対象" });
      await db.insert(endpoints).values({ id: 1, domainId: 1, method: "GET", path: "/" });
      await db.insert(flows).values({ id: 1, domainId: 1, name: "購入" });
      await db.insert(perspectives).values([
        { id: 1, title: "リプレイ", sortOrder: 1, target: "FLOW" },
        { id: 2, title: "SQLi", sortOrder: 2 },
      ]);
      await db.insert(testItems).values([
        { domainId: 1, flowId: 1, perspectiveId: 1 },
        { domainId: 1, endpointId: 1, perspectiveId: 2 },
      ]);
      await db.insert(findings).values({ id: 1, domainId: 1, title: "手順飛ばし" });
      await db.insert(findingFlows).values({ findingId: 1, flowId: 1, sortOrder: 0 });
      const statements: string[] = [];
      const prepare = sqlite.prepare.bind(sqlite);
      vi.spyOn(sqlite, "prepare").mockImplementation((statement: string) => {
        statements.push(statement);
        return prepare(statement);
      });

      const res = await app.request("/api/reports/domains/1", {
        headers: { Authorization: await getAuthHeader(MEMBER) },
      });
      const report = domainReportResponseSchema.parse(await readJson(res));

      expect(report.appendix?.flows).toEqual([]);
      expect(report.appendix?.testResults).toEqual([
        {
          endpointId: 1,
          items: [{ perspectiveTitle: "SQLi", progress: "NOT_STARTED", result: "UNDETERMINED" }],
        },
      ]);
      expect(report.findings[0]?.flows).toEqual([]);
      expect(
        statements.filter((statement) =>
          /from "(flows|flow_steps|finding_flows)"/i.test(statement),
        ),
      ).toEqual([]);

      const findingRes = await app.request("/api/reports/findings/1", {
        headers: { Authorization: await getAuthHeader(MEMBER) },
      });
      const findingReport = findingReportResponseSchema.parse(await readJson(findingRes));
      expect(findingReport.finding.flows).toEqual([]);
    });

    it("ドメインの報告書の設定を返し、作成者が未設定ならシステム設定の作成者で補う", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(settings).values({ id: 1, reportAuthor: "株式会社サンプル" });
      const sections = [
        { kind: "text" as const, title: "はじめに", body: "本文", pageBreakBefore: false },
        { kind: "summary" as const },
        { kind: "findings" as const },
        { kind: "appendix" as const, enabled: true },
      ];
      await db.insert(domains).values({ id: 1, name: "App", reportSections: sections });

      const res = await app.request("/api/reports/domains/1", {
        headers: {
          Authorization: await getAuthHeader(MEMBER),
        },
      });
      const report = domainReportResponseSchema.parse(await readJson(res));
      // 遷移フローの指定が無い保存済みの構成は、含めない指定で補う
      expect(report.config).toEqual({
        layout: "standard",
        author: "株式会社サンプル",
        sections: sections.map((section) =>
          section.kind === "appendix" ? { ...section, flows: false } : section,
        ),
      });
      // 作成日は表紙にだけ出す。標準では入れず、日付が変わっても PDF を作り直さない
      expect(report.generatedOn).toBeUndefined();
    });

    it("表紙付きでは作成日を入れ、付録が無効なら付録を読まない", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({
        id: 1,
        name: "App",
        reportLayout: "cover",
        reportAuthor: "診断 太郎",
        reportSections: [
          { kind: "summary" },
          { kind: "findings" },
          { kind: "appendix", enabled: false },
        ],
      });
      await db.insert(endpoints).values({ id: 1, domainId: 1, method: "GET", path: "/" });

      const res = await app.request("/api/reports/domains/1", {
        headers: {
          Authorization: await getAuthHeader(MEMBER),
        },
      });
      const report = domainReportResponseSchema.parse(await readJson(res));
      expect(report.config.author).toBe("診断 太郎");
      expect(report.generatedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(report.appendix).toBeNull();
    });

    it("SPAと衝突する /reports/domain/:id は API として提供しない", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 2, name: "Legacy Route Domain" });
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/reports/domain/2", {
        headers: { Authorization: authHeader },
      });
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/reports/findings/:findingId", () => {
    it("returns 401 when unauthenticated", async () => {
      const { app } = await createReportsTestApp();
      const res = await app.request("/api/reports/findings/1");
      expect(res.status).toBe(401);
    });

    it("returns 404 when finding does not exist", async () => {
      const { app } = await createReportsTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/reports/findings/999", {
        headers: { Authorization: authHeader },
      });
      expect(res.status).toBe(404);
      expect(await readJson(res)).toEqual({ error: FINDING_NOT_FOUND });
    });

    it("returns 404 for member when finding or parent domain is deleted", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values([
        { id: 1, name: "Active Domain", deleted: false },
        { id: 2, name: "Deleted Domain", deleted: true },
      ]);
      await db.insert(findings).values([
        { id: 10, domainId: 1, title: "Deleted Finding", deleted: true },
        { id: 20, domainId: 2, title: "Finding under Deleted Domain", deleted: false },
      ]);

      const memberHeader = await getAuthHeader(MEMBER);

      const res1 = await app.request("/api/reports/findings/10", {
        headers: { Authorization: memberHeader },
      });
      expect(res1.status).toBe(404);

      const res2 = await app.request("/api/reports/findings/20", {
        headers: { Authorization: memberHeader },
      });
      expect(res2.status).toBe(404);

      const adminHeader = await getAuthHeader(ADMIN);
      const adminRes = await app.request("/api/reports/findings/10", {
        headers: { Authorization: adminHeader },
      });
      expect(adminRes.status).toBe(200);
      expect((await readJson(adminRes)).finding.deleted).toBe(true);
    });

    it("returns finding report data with domain info and rendered title", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({
        id: 1,
        name: "Test Domain",
        url: "https://test.local",
        surveyItems: ["Webアプリケーション診断"],
        reportSections: [
          { kind: "summary" },
          { kind: "findings" },
          { kind: "appendix", enabled: false, flows: true },
        ],
      });
      await db.insert(findings).values({
        id: 100,
        domainId: 1,
        title: "SQL Injection",
        riskLevel: "高",
        severity: "高",
        feasibility: "中",
        reproductionSteps: ["1. ペイロード送信", "2. エラー確認"],
        references: [{ title: "OWASP", url: "https://owasp.org", publisher: "OWASP" }],
      });
      await db.insert(endpoints).values({ id: 1, domainId: 1, method: "POST", path: "/login" });
      await db
        .insert(findingLocations)
        .values({ findingId: 100, endpointId: 1, parameter: "user" });
      await db.insert(flows).values({ id: 1, domainId: 1, name: "ログイン", deleted: true });
      await db.insert(findingFlows).values({ findingId: 100, flowId: 1 });
      await db.insert(settings).values({
        id: 1,
        reportTitle: "所見報告_{{domain.name}}",
      });

      const authHeader = await getAuthHeader(MEMBER);
      const res = await app.request("/api/reports/findings/100", {
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.title).toBe("所見報告_Test Domain");
      expect(data.finding.id).toBe(100);
      expect(data.finding.title).toBe("SQL Injection");
      expect(data.finding.domain.name).toBe("Test Domain");
      expect(data.finding.domain.surveyItems).toEqual(["Webアプリケーション診断"]);
      expect(data.finding.locations).toEqual([
        {
          endpointId: 1,
          method: "POST",
          origin: "https://test.local",
          path: "/login",
          parameter: "user",
          role: null,
        },
      ]);
      expect(data.finding.flows).toEqual([{ id: 1, name: "ログイン" }]);
    });

    it("returns 400 for invalid non-integer findingId", async () => {
      const { app } = await createReportsTestApp();
      const authHeader = await getAuthHeader(MEMBER);
      const res = await app.request("/api/reports/findings/invalid", {
        headers: { Authorization: authHeader },
      });
      expect(res.status).toBe(400);
    });

    it("SPAと衝突する /reports/finding/:id は API として提供しない", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "Domain" });
      await db.insert(findings).values({ id: 50, domainId: 1, title: "Finding 50" });
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/reports/finding/50", {
        headers: { Authorization: authHeader },
      });
      expect(res.status).toBe(404);
    });

    it("Accept: text/html でも認証を迂回できない（未認証データ漏洩の回帰防止）", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "Secret Domain" });
      await db.insert(findings).values({
        id: 1,
        domainId: 1,
        title: "機密の所見",
        description: "外部に出てはいけない内容",
      });

      for (const path of ["/api/reports/domains/1", "/api/reports/findings/1"]) {
        const res = await app.request(path, {
          headers: { Accept: "text/html,application/xhtml+xml" },
        });
        expect(res.status).toBe(401);
        expect(await res.text()).not.toContain("機密の所見");
      }
    });
  });

  describe("Markdown の出力", () => {
    it("ドメインの報告書の Markdown を返し、画像のリンクは素の URL のまま返す", async () => {
      const { app, db } = await createReportsTestApp();
      const image = "0b6c3c55-4a8e-4d3c-9a36-2a6b3f7a1c11.png";
      await db.insert(domains).values({ id: 1, name: "App" });
      await db.insert(findings).values({
        id: 1,
        domainId: 1,
        title: "XSS",
        description: `![](/api/attachments/${image})`,
      });

      const res = await app.request("/api/reports/domains/1/markdown", {
        headers: {
          Authorization: await getAuthHeader(MEMBER),
        },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
      // 署名は JSON の応答だけに付く。クライアントは Bearer で画像を取得して zip にする
      expect(await res.text()).toContain(`![](/api/attachments/${image})\n`);
    });

    it("Finding 単体の報告書も、閲覧できなければ 404", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "App", deleted: true });
      await db.insert(findings).values({ id: 1, domainId: 1, title: "XSS" });
      const res = await app.request("/api/reports/findings/1/markdown", {
        headers: {
          Authorization: await getAuthHeader(MEMBER),
        },
      });
      expect(res.status).toBe(404);
    });
  });

  describe("脆弱性リスト", () => {
    it("CSV は BOM 付きで、見出しの行と該当箇所ごとの行を返す", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "App" });
      await db.insert(endpoints).values({ id: 1, domainId: 1, method: "GET", path: "/search" });
      await db.insert(findings).values({ id: 1, domainId: 1, title: "=XSS" });
      await db.insert(findingLocations).values({ findingId: 1, endpointId: 1, parameter: "q" });

      const res = await app.request("/api/reports/domains/1/vulnerabilities/csv", {
        headers: {
          Authorization: await getAuthHeader(MEMBER),
        },
      });
      expect(res.status).toBe(200);
      const csv = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(
        await res.arrayBuffer(),
      );
      expect(csv).toBe(
        "\uFEFF番号,脆弱性名称,危険度,パス,パラメータ名,備考\r\n1,'=XSS,その他,GET /search,q,\r\n",
      );
    });

    it("columns=detailed は概要と再現手順の列を加え、知らない値は標準の列にする", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "App" });
      await db.insert(findings).values({
        id: 1,
        domainId: 1,
        title: "XSS",
        description: "値を**エスケープしない**。",
        reproductionSteps: ["q=<script> を送る"],
      });
      const csv = async (query: string) => {
        const res = await app.request(`/api/reports/domains/1/vulnerabilities/csv${query}`, {
          headers: { Authorization: await getAuthHeader(MEMBER) },
        });
        expect(res.status).toBe(200);
        return (await res.text()).replace(/^\uFEFF/, "");
      };

      expect(await csv("?columns=detailed")).toBe(
        "番号,脆弱性名称,危険度,パス,パラメータ名,概要,再現手順,備考\r\n1,XSS,その他,,,値をエスケープしない。,q=<script> を送る,\r\n",
      );
      expect(await csv("?columns=unknown")).toBe(
        "番号,脆弱性名称,危険度,パス,パラメータ名,備考\r\n1,XSS,その他,,,\r\n",
      );
    });

    it("閲覧できないドメインは 404", async () => {
      const { app, db } = await createReportsTestApp();
      await db.insert(domains).values({ id: 1, name: "App", deleted: true });
      const res = await app.request("/api/reports/domains/1/vulnerabilities/markdown", {
        headers: {
          Authorization: await getAuthHeader(MEMBER),
        },
      });
      expect(res.status).toBe(404);
    });
  });
});
