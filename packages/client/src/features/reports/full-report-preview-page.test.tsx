// @vitest-environment jsdom
import { DEFAULT_REPORT_SECTIONS, type ReportAppendix } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { toast } from "../../shared/components/toast";
import { buildReportSetting } from "../../test/fixtures";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as reportsApi from "./api";
import { findingHasLeftover } from "./components/report-leftover-warning";
import { FullReportPreviewPage } from "./pages/full-report-preview-page";
import { reportToolbarLabels } from "./test-toolbar";
import type { FullReportData } from "./types";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  fetchDomainReportApi: vi.fn(),
  fetchFindingReportApi: vi.fn(),
  fetchDomainReportPdfApi: vi.fn(),
  fetchFindingReportPdfApi: vi.fn(),
  fetchDomainReportMarkdownApi: vi.fn(),
  fetchFindingReportMarkdownApi: vi.fn(),
  fetchAttachmentApi: vi.fn(),
}));

vi.mock("../../shared/components/toast", () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));

function renderPage() {
  localStorage.setItem("riskarm_token", "member-token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "member", isAdmin: false },
  });
  return renderWithProviders(
    <Routes>
      <Route path="/domains/:domainId/report" element={<FullReportPreviewPage />} />
    </Routes>,
    { route: "/domains/10/report" },
  );
}

const mockFullReport: FullReportData = {
  title: "脆弱性診断結果_Example Domain",
  domain: {
    id: 10,
    name: "Example Domain",
    description: "テストドメイン",
    url: "https://example.com",
    startDate: "2026-09-01T00:00:00Z",
    endDate: "2026-09-10T00:00:00Z",
    surveyItems: ["SQLインジェクション", "XSS"],
  },
  findings: [
    {
      id: 101,
      title: "SQL Injection",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: 2,
      status: "COMPLETED",
      notFound: false,
      severity: "重大",
      feasibility: "高",
      riskLevel: "緊急",
      severityReason: "DB全データ流出リスク",
      feasibilityReason: "攻撃ツールで容易に実行可能",
      locations: [
        {
          endpointId: 1,
          method: "POST",
          origin: "https://example.com",
          path: "/login",
          parameter: "username",
          role: null,
        },
      ],
      description: "ログインフォームにおけるSQLi",
      reproductionSteps: ["1. ペイロード送信", "2. ログインバイパス確認"],
      solutions: "プレースホルダを利用してください",
      otherRemarks: "WAF設定も推奨",
      references: [{ title: "SQL Injection", url: "https://owasp.org/sqli", publisher: "OWASP" }],
      flows: [],
    },
    {
      id: 102,
      title: "クロスサイト・スクリプティング",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: null,
      status: "COMPLETED",
      notFound: true,
      severity: "その他",
      feasibility: "不可",
      riskLevel: "その他",
      severityReason: "",
      feasibilityReason: "",
      locations: [
        {
          endpointId: 2,
          method: "GET",
          origin: "https://example.com",
          path: "/search",
          parameter: "q",
          role: null,
        },
      ],
      description: "検索パラメータの調査結果、脆弱性は検知されず",
      reproductionSteps: ["1. 通常文字列送信"],
      solutions: "",
      otherRemarks: "",
      references: [],
      flows: [],
    },
  ],
  settings: buildReportSetting(),
  config: { layout: "standard", author: "", sections: DEFAULT_REPORT_SECTIONS },
  appendix: {
    scope: [],
    testResults: [],
    flows: [],
    authz: { roles: [], endpoints: [], cells: [], splitEndpointIds: [] },
  },
};

describe("FullReportPreviewPage", () => {
  it("指摘が0件でも診断実施項目を別の紙面にし、続きの文章をその後に置く", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
      ...mockFullReport,
      findings: [],
      config: {
        ...mockFullReport.config,
        sections: [
          { kind: "summary" },
          { kind: "findings" },
          { kind: "text", title: "おわりに", body: "本文", pageBreakBefore: false },
        ],
      },
    });
    renderPage();
    const overview = await screen.findByRole("heading", { name: "診断結果の概要" });
    const survey = screen.getByRole("heading", { name: "診断実施項目" });
    expect(survey.closest(".report-paper")).not.toBe(overview.closest(".report-paper"));
    expect(screen.getByRole("heading", { name: "おわりに" }).closest(".report-paper")).toBe(
      survey.closest(".report-paper"),
    );
  });

  it.each(["findings", "appendix"] as const)(
    "概要に続く文章は非表示の%sを挟んでも同じ紙面に続く",
    async (kind) => {
      const text = (title: string) => ({
        kind: "text" as const,
        title,
        body: "本文",
        pageBreakBefore: false,
      });
      const omitted =
        kind === "findings"
          ? { kind: "findings" as const }
          : { kind: "appendix" as const, enabled: false, flows: false };
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        findings: [],
        domain: { ...mockFullReport.domain, surveyItems: [] },
        config: {
          ...mockFullReport.config,
          sections: [{ kind: "summary" }, text("文章A"), omitted, text("文章B")],
        },
      });
      renderPage();
      const overview = await screen.findByRole("heading", { name: "診断結果の概要" });
      for (const name of ["文章A", "文章B"])
        expect(screen.getByRole("heading", { name }).closest(".report-paper")).toBe(
          overview.closest(".report-paper"),
        );
    },
  );

  it("空の指摘事項を挟む文章は改ページの指定がなければ同じ紙面に続く", async () => {
    const text = (title: string) => ({
      kind: "text" as const,
      title,
      body: title,
      pageBreakBefore: false,
    });
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
      ...mockFullReport,
      findings: [],
      config: {
        ...mockFullReport.config,
        sections: [
          text("文章A"),
          { kind: "findings" },
          text("文章B"),
          { kind: "summary" },
          { kind: "appendix", enabled: false, flows: false },
        ],
      },
    });
    renderPage();
    const a = await screen.findByRole("heading", { name: "文章A" });
    const b = screen.getByRole("heading", { name: "文章B" });
    expect(a.closest(".report-paper")).toBe(b.closest(".report-paper"));
  });
  it("概要だけを出す構成は存在しない指摘ページへのリンクを出さない", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
      ...mockFullReport,
      config: { ...mockFullReport.config, sections: [{ kind: "summary" }] },
    });
    renderPage();
    await screen.findByRole("heading", { name: "検出された脆弱性一覧" });
    expect(document.querySelector("[data-report-page-target]")).toBeNull();
    expect(document.querySelector('a[href^="#finding-"]')).toBeNull();
    expect(document.querySelector(".report-index-table")).toHaveTextContent("SQL Injection");
  });
  it("評価基準のマトリクスは共通の危険度計算と一致する", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
    renderPage();
    const matrix = await screen.findByRole("table", { name: "危険度の判定基準" });
    const axis = [...matrix.querySelectorAll("tbody th")].find(
      (cell) => cell.textContent === "実現度",
    );
    expect(axis).toHaveAttribute("rowspan", "4");
    expect(axis).toHaveAttribute("scope", "rowgroup");
    expect(matrix.querySelector("thead")).not.toHaveTextContent("実現度");
    const cells = [...matrix.querySelectorAll(":scope > tbody > tr > td")].map(
      (cell) => cell.textContent,
    );
    expect(cells).toEqual([
      "緊急",
      "緊急",
      "高",
      "中",
      "その他",
      "緊急",
      "高",
      "中",
      "低",
      "その他",
      "高",
      "中",
      "低",
      "低",
      "その他",
      "中",
      "低",
      "低",
      "低",
      "その他",
    ]);
  });
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.print = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete document.documentElement.dataset.theme;
  });

  it("renders loading state initially", () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchDomainReportApi).mockReturnValue(new Promise(() => {}));

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/report" element={<FullReportPreviewPage />} />
      </Routes>,
      { route: "/domains/10/report" },
    );

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText("報告書を生成中...")).toBeInTheDocument();
  });

  it("renders error state when API fails", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchDomainReportApi).mockRejectedValue(new Error("レポート生成エラー"));

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/report" element={<FullReportPreviewPage />} />
      </Routes>,
      { route: "/domains/10/report" },
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("報告書の取得に失敗しました");
      expect(screen.getByText("レポート生成エラー")).toBeInTheDocument();
    });
    // サーバーで PDF を描画するときはこの目印で待たずに失敗とし、ボタンの文字を除いた文をエラーの文にする
    expect(document.querySelector("[data-report-error] [data-error-message]")?.textContent).toBe(
      "報告書の取得に失敗しました: レポート生成エラー",
    );
    expect(document.querySelector("[data-report-ready]")).toBeNull();
    // サイドバーの無い画面なので、戻り先と再試行を置く
    expect(screen.getByRole("link", { name: "ドメインの詳細に戻る" })).toHaveAttribute(
      "href",
      "/domains/10",
    );
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));
    expect(await screen.findByText("1. SQL Injection")).toBeInTheDocument();
  });

  it("ドメインが無いときは見つからないことを示し、再試行を出さない", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockRejectedValue(
      new ApiError(
        404,
        { error: "診断対象ドメインが見つかりません" },
        "診断対象ドメインが見つかりません",
      ),
    );
    renderPage();

    expect(
      await screen.findByRole("heading", { level: 1, name: "ドメインが見つかりません。" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "再試行" })).toBeNull();
    expect(document.querySelector("[data-report-error]")).not.toBeNull();
    // 詳細の画面も見つからないので、一覧に戻す
    expect(screen.getByRole("link", { name: "ドメインに戻る" })).toHaveAttribute(
      "href",
      "/domains",
    );
  });

  it("読み込み中のツールバーに、読み込み後と同じ操作が同じ順に並ぶ", async () => {
    let resolveReport: (data: FullReportData) => void = () => {};
    vi.mocked(reportsApi.fetchDomainReportApi).mockReturnValue(
      new Promise((resolve) => {
        resolveReport = resolve;
      }),
    );
    renderPage();

    await screen.findByRole("status");
    const loading = reportToolbarLabels();
    resolveReport(mockFullReport);
    await screen.findByRole("link", { name: "ドメインの詳細に戻る" });
    expect(reportToolbarLabels()).toEqual(loading);
  });

  it("renders cover page, summary tables, and all findings successfully", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/report" element={<FullReportPreviewPage />} />
      </Routes>,
      { route: "/domains/10/report" },
    );

    await waitFor(() => {
      // タイトル展開
      expect(screen.getAllByText("脆弱性診断結果_Example Domain").length).toBeGreaterThan(0);
      expect(document.title).toBe("脆弱性診断結果_Example Domain");
      // 表紙が無いので概要の紙面にタイトルを出す
      expect(screen.getByText(mockFullReport.title, { selector: "p" })).toBeInTheDocument();

      // ドメイン情報
      expect(screen.getByText("Example Domain")).toBeInTheDocument();
      expect(screen.getByText("https://example.com")).toBeInTheDocument();
      expect(screen.getByText("SQLインジェクション")).toBeInTheDocument();

      // 最も深刻な脆弱性の危険度
      expect(screen.getAllByText("緊急").length).toBeGreaterThan(0);

      expect(screen.getByRole("heading", { name: "検出された脆弱性一覧" })).toBeInTheDocument();
      expect(screen.getAllByText("SQL Injection").length).toBeGreaterThan(0);

      expect(
        screen.getByRole("heading", { name: "検出されなかった脆弱性一覧" }),
      ).toBeInTheDocument();
      expect(screen.getAllByText("[未検出] クロスサイト・スクリプティング").length).toBeGreaterThan(
        0,
      );

      // Finding のブロック。未検出は一覧表と同じく1始まり
      expect(screen.getByText("1. SQL Injection")).toBeInTheDocument();
      expect(screen.getByText("1. [未検出] クロスサイト・スクリプティング")).toBeInTheDocument();
      expect(screen.getByText("発生箇所")).toBeInTheDocument();
      expect(screen.getByText("調査箇所")).toBeInTheDocument();
      // 紙でも参照先が読めるよう URL を文字で出す
      expect(screen.getByRole("link", { name: "SQL Injection（OWASP）" })).toBeInTheDocument();
      expect(screen.getByText("https://owasp.org/sqli")).toBeInTheDocument();
    });

    // 目次のリンク先が実在すること（アンカーが無いと報告書の目次が全て無効になる）
    const links = [...document.querySelectorAll('a[href^="#finding-"]')];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const fragment = link.getAttribute("href") ?? "";
      expect(fragment.startsWith("#")).toBe(true);
      expect(document.getElementById(fragment.slice(1))).not.toBeNull();
    }
  });

  it("印刷はブラウザの印刷を開き、戻るはドメインの詳細へ移る", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
    renderPage();

    expect(await screen.findByRole("link", { name: "ドメインの詳細に戻る" })).toHaveAttribute(
      "href",
      "/domains/10",
    );
    fireEvent.click(screen.getByRole("button", { name: "印刷" }));
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(reportsApi.fetchDomainReportPdfApi).not.toHaveBeenCalled();
  });

  it("アプリがダークテーマでも紙面はライトテーマで描画する", async () => {
    document.documentElement.dataset.theme = "dark";
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
    renderPage();

    const heading = await screen.findByText("1. SQL Injection");

    expect(heading.closest("[data-theme]")).toHaveAttribute("data-theme", "light");
  });

  it("サーバーの PDF 描画が待つ目印は、データを描画できたときだけ付ける", async () => {
    let resolveReport: (data: FullReportData) => void = () => {};
    vi.mocked(reportsApi.fetchDomainReportApi).mockReturnValue(
      new Promise((resolve) => {
        resolveReport = resolve;
      }),
    );
    renderPage();

    await screen.findByRole("status");
    expect(document.querySelector("[data-report-ready]")).toBeNull();

    resolveReport(mockFullReport);
    await waitFor(() => {
      expect(document.querySelector("[data-report-ready]")).not.toBeNull();
    });
  });

  it("PDFダウンロードでサーバー生成の PDF をタイトル名で保存する", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
    let resolvePdf: (blob: Blob) => void = () => {};
    vi.mocked(reportsApi.fetchDomainReportPdfApi).mockReturnValue(
      new Promise((resolve) => {
        resolvePdf = resolve;
      }),
    );
    // jsdom には無いので、spyOn できるよう空の実装を置く（restoreAllMocks でここへ戻る）
    URL.createObjectURL ??= () => "";
    URL.revokeObjectURL ??= () => {};
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    let anchorWasAttached = false;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      // Firefox は DOM に無いアンカーの click ではダウンロードしない
      anchorWasAttached = document.body.contains(this);
    });
    renderPage();

    const button = await screen.findByRole("button", { name: "PDFダウンロード" });
    fireEvent.click(button);

    // 生成中は二重に押せず、支援技術にも処理中と伝わる
    await waitFor(() => expect(button).toHaveAttribute("aria-busy", "true"));
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(reportsApi.fetchDomainReportPdfApi).toHaveBeenCalledTimes(1);
    expect(reportsApi.fetchDomainReportPdfApi).toHaveBeenCalledWith(10);

    resolvePdf(new Blob(["%PDF"], { type: "application/pdf" }));
    await waitFor(() => expect(clickSpy).toHaveBeenCalled());
    const anchor = clickSpy.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("脆弱性診断結果_Example Domain.pdf");
    expect(anchor.href).toBe("blob:report");
    expect(anchorWasAttached).toBe(true);
    expect(document.body.contains(anchor)).toBe(false);
    // Safari は click の後で blob を読みに行くので、すぐには破棄しない
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:report"));
    await waitFor(() => expect(button).not.toHaveAttribute("aria-busy"));
  });

  it("Markdown の zip を保存し、含められなかった画像があれば知らせる", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
    vi.mocked(reportsApi.fetchDomainReportMarkdownApi).mockResolvedValue(
      "![](/api/attachments/0b6c3c55-4a8e-4d3c-9a36-2a6b3f7a1c11.png)\n![](/api/attachments/1b6c3c55-4a8e-4d3c-9a36-2a6b3f7a1c11.png)",
    );
    vi.mocked(reportsApi.fetchAttachmentApi).mockRejectedValue(
      new ApiError(404, {}, "添付ファイルが見つかりません"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    URL.createObjectURL ??= () => "";
    URL.revokeObjectURL ??= () => {};
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Markdown（zip）" }));

    await waitFor(() => expect(clickSpy).toHaveBeenCalled());
    expect((clickSpy.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      "脆弱性診断結果_Example Domain.zip",
    );
    expect(toast.warning).toHaveBeenCalledWith(
      "画像 2 件を含められませんでした",
      expect.anything(),
    );
  });

  it("PDF 生成に失敗したらサーバーのメッセージを通知し、再試行できる", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
    vi.mocked(reportsApi.fetchDomainReportPdfApi).mockRejectedValue(
      new Error("PDF生成の上限に達しました。しばらくしてから再試行してください"),
    );
    renderPage();

    const button = await screen.findByRole("button", { name: "PDFダウンロード" });
    fireEvent.click(button);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("PDFの生成に失敗しました", {
        description: "PDF生成の上限に達しました。しばらくしてから再試行してください",
      });
    });
    expect(button).not.toHaveAttribute("aria-disabled");
  });

  it("reports zero detections without a remediation warning when all findings are notFound", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    const allNotFoundReport: FullReportData = {
      ...mockFullReport,
      findings: [
        {
          ...mockFullReport.findings[1],
          notFound: true,
          riskLevel: "その他",
        },
      ],
    };
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(allNotFoundReport);

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/report" element={<FullReportPreviewPage />} />
      </Routes>,
      { route: "/domains/10/report" },
    );

    await waitFor(() => {
      expect(screen.queryByText("検出された脆弱性一覧")).not.toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "検出されなかった脆弱性一覧" }),
      ).toBeInTheDocument();
      expect(document.querySelector("#report-summary .report-assessment")).toBeNull();
      expect(screen.getByText("検出された脆弱性はありません。")).toBeInTheDocument();
    });
  });

  describe("付録", () => {
    const appendix: ReportAppendix = {
      scope: [
        {
          id: 1,
          method: "POST",
          origin: "https://example.com",
          path: "/login",
          progressCounts: { NOT_STARTED: 0, WIP: 0, COMPLETED: 2, BLOCKED: 0, SKIPPED: 1 },
        },
        {
          id: 2,
          method: "GET",
          origin: "https://example.com",
          path: "/search",
          progressCounts: { NOT_STARTED: 0, WIP: 0, COMPLETED: 0, BLOCKED: 0, SKIPPED: 0 },
        },
      ],
      testResults: [
        {
          endpointId: 1,
          items: [
            {
              perspectiveTitle: "SQLインジェクション",
              progress: "COMPLETED",
              result: "VULNERABLE",
            },
            { perspectiveTitle: "CSRF", progress: "SKIPPED", result: "UNDETERMINED" },
          ],
        },
      ],
      flows: [],
      authz: {
        roles: [
          { id: 1, name: "管理者" },
          { id: 2, name: "一般" },
        ],
        endpoints: [
          { id: 1, method: "POST", origin: "https://example.com", path: "/login" },
          { id: 2, method: "GET", origin: "https://example.com", path: "/search" },
        ],
        cells: [
          { endpointId: 1, roleId: 1, target: "OWN", expected: "ALLOW", actual: "ALLOW" },
          { endpointId: 1, roleId: 2, target: "OWN", expected: "DENY", actual: "ALLOW" },
          { endpointId: 2, roleId: 2, target: "OWN", expected: "DENY", actual: "UNVERIFIED" },
        ],
        splitEndpointIds: [],
      },
    };

    it("診断範囲・実施結果・認可マトリクスを表で出し、認可の不一致は文字でも示す", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({ ...mockFullReport, appendix });
      renderPage();

      const scope = within(await screen.findByRole("table", { name: "診断範囲" }));
      const loginRow = scope.getByRole("row", { name: /\/login/ });
      expect(within(loginRow).getByRole("rowheader")).toHaveTextContent("/login");
      expect(within(loginRow).getByRole("link", { name: "/login" })).toHaveAttribute(
        "href",
        "https://example.com/login",
      );
      expect(
        within(loginRow)
          .getAllByRole("cell")
          .map((cell) => cell.textContent),
      ).toEqual(["POST", "0", "0", "2", "0", "1"]);
      expect(scope.getByRole("columnheader", { name: "実施不可" })).toBeInTheDocument();

      // 実施結果は診断項目のあるエンドポイントだけ
      const results = within(screen.getByRole("table", { name: "POST https://example.com/login" }));
      expect(
        within(results.getByRole("row", { name: /SQLインジェクション/ }))
          .getAllByRole("cell")
          .map((cell) => cell.textContent),
      ).toEqual(["SQLインジェクション", "完了", "脆弱性あり"]);
      expect(screen.queryByRole("table", { name: "GET https://example.com/search" })).toBeNull();

      const authz = within(screen.getByRole("table", { name: "認可マトリクス" }));
      const authzCells = (path: RegExp) =>
        within(authz.getByRole("row", { name: path }))
          .getAllByRole("cell")
          .map((cell) => cell.textContent);
      // ロールごとに期待・結果の2列。行の無い組み合わせは期待未設定・未確認
      expect(authzCells(/\/login/)).toEqual(["許可", "許可", "拒否", "許可≠ 不一致"]);
      expect(authzCells(/\/search/)).toEqual(["未設定", "未確認", "拒否", "未確認"]);
      expect(authz.getAllByText("≠ 不一致")).toHaveLength(1);
    });

    it("構成の順に描き、付録の前後で縦の紙面を分ける", async () => {
      const text = (title: string) => ({
        kind: "text" as const,
        title,
        body: `${title}の本文`,
        pageBreakBefore: false,
      });
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        appendix,
        config: {
          layout: "standard",
          author: "",
          sections: [
            text("はじめに"),
            { kind: "findings" },
            { kind: "appendix", enabled: true, flows: false },
            { kind: "summary" },
            text("おわりに"),
          ],
        },
      });
      renderPage();

      await screen.findByText("おわりにの本文");
      const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
      const order = [
        "はじめに",
        "1. SQL Injection",
        "付録 / 診断範囲",
        "診断結果の概要",
        "おわりに",
      ].map((name) => headings.indexOf(name));
      expect(order.every((index) => index >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));

      const paperOf = (name: string) =>
        screen.getByRole("heading", { level: 2, name }).closest("[data-theme]");
      expect(paperOf("はじめに")).not.toBe(paperOf("1. SQL Injection"));
      expect(paperOf("診断結果の概要")).not.toBe(paperOf("おわりに"));
      expect(paperOf("はじめに")).not.toBe(paperOf("おわりに"));
    });

    it("データの無い節は出さず、全節が空なら付録自体を出さない", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        appendix: { ...appendix, testResults: [], authz: { ...appendix.authz, cells: [] } },
      });
      const { unmount } = renderPage();

      expect(await screen.findByRole("table", { name: "診断範囲" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "実施結果" })).toBeNull();
      expect(screen.queryByRole("heading", { name: "認可マトリクス" })).toBeNull();
      unmount();

      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
      renderPage();
      await screen.findByText("1. SQL Injection");
      expect(screen.queryByRole("heading", { name: "付録" })).toBeNull();
    });
  });

  it("表紙付きのレイアウトでは、表紙にタイトル・作成者・作成日を出す", async () => {
    vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
      ...mockFullReport,
      config: { ...mockFullReport.config, layout: "cover", author: "株式会社サンプル" },
      generatedOn: "2026-10-08",
    });
    renderPage();

    const cover = await screen.findByRole("region", { name: "表紙" });
    expect(within(cover).getByRole("heading", { level: 2 })).toHaveTextContent(
      mockFullReport.title,
    );
    // 表紙の題名は h2 にし、画面の h1 はツールバーの題名の 1 つだけにする
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(mockFullReport.title);
    expect(within(cover).getByText("株式会社サンプル")).toBeInTheDocument();
    expect(within(cover).getByText("2026年10月8日")).toBeInTheDocument();
    // 表紙にタイトルがあるので、概要の紙面には重ねて出さない
    expect(screen.queryByText(mockFullReport.title, { selector: "p" })).toBeNull();
  });

  describe("テンプレートの穴埋めの記号の警告", () => {
    const [found, notFound] = mockFullReport.findings;

    it("報告書に出る欄をすべて検査し、未検出では載せない欄を検査しない", () => {
      expect(findingHasLeftover(found)).toBe(false);
      const fields = [
        { title: "{機能名}のSQLi" },
        { description: "!!TODO!!" },
        { reproductionSteps: ["1. 送信", "{{確認する値}}"] },
        { otherRemarks: "!!TODO!!" },
        { references: [{ title: "{製品名}の文書", url: "https://example.com" }] },
        { references: [{ title: "文書", url: "https://example.com/{{対象}}" }] },
        { references: [{ title: "文書", url: "", publisher: "{組織名}" }] },
        { severityReason: "!!TODO!!" },
        { feasibilityReason: "!!TODO!!" },
        { solutions: "!!TODO!!" },
      ];
      for (const field of fields) {
        expect([field, findingHasLeftover({ ...found, ...field })]).toEqual([field, true]);
      }
      for (const field of fields.slice(7)) {
        expect([field, findingHasLeftover({ ...notFound, ...field })]).toEqual([field, false]);
      }
    });

    it("穴埋めの記号が残っている Finding と構成の文章を件数とリンクで示し、編集できない Finding は詳細へリンクする", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        findings: [
          { ...found, solutions: "!!TODO!!" },
          { ...notFound, assignedUserId: 2, description: "!!TODO!!" },
        ],
        config: {
          ...mockFullReport.config,
          sections: [
            ...DEFAULT_REPORT_SECTIONS,
            { kind: "text", title: "はじめに", body: "{{対象}}", pageBreakBefore: false },
          ],
        },
      });
      renderPage();

      const warning = await screen.findByText(/テンプレートの穴埋めの記号が残っています/);
      const box = warning.closest("[role=status]") as HTMLElement;
      expect(warning).toHaveTextContent("3件");
      await waitFor(() =>
        expect(within(box).getByRole("link", { name: "SQL Injection" })).toHaveAttribute(
          "href",
          "/findings/101/edit",
        ),
      );
      expect(
        within(box).getByRole("link", { name: "[未検出] クロスサイト・スクリプティング" }),
      ).toHaveAttribute("href", "/findings/102");
      expect(within(box).getByRole("link", { name: "報告書の構成の文章" })).toHaveAttribute(
        "href",
        "/domains/10/report/settings",
      );
    });

    it("穴埋めの記号が無ければ警告を出さない", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue(mockFullReport);
      renderPage();
      await screen.findByText("1. SQL Injection");
      expect(screen.queryByText(/テンプレートの穴埋めの記号が残っています/)).toBeNull();
      expect(screen.queryByText(/報告書にないFindingへの参照があります/)).toBeNull();
    });
  });

  describe("Finding の参照", () => {
    const [found, notFound] = mockFullReport.findings;

    it("報告書にある Finding は今のタイトルと番号で、その Finding へのページ内リンクにする", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        findings: [{ ...found, description: "[旧題](finding:102) を参照" }, notFound],
        config: {
          ...mockFullReport.config,
          sections: [
            ...DEFAULT_REPORT_SECTIONS,
            {
              kind: "text",
              title: "はじめに",
              body: "[旧題](finding:101)",
              pageBreakBefore: false,
            },
          ],
        },
      });
      renderPage();

      expect(
        await screen.findByRole("link", {
          name: "クロスサイト・スクリプティング（未検出の指摘 1）",
        }),
      ).toHaveAttribute("href", "#finding-102");
      expect(screen.getByRole("link", { name: "SQL Injection（指摘事項 1）" })).toHaveAttribute(
        "href",
        "#finding-101",
      );
    });

    it("報告書にない Finding への参照はラベルの文字にし、参照のある Finding と構成の文章を警告で示す", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        findings: [found, { ...notFound, otherRemarks: "[消えた題](finding:9)" }],
        config: {
          ...mockFullReport.config,
          sections: [
            ...DEFAULT_REPORT_SECTIONS,
            {
              kind: "text",
              title: "はじめに",
              body: "[別の題](finding:8)",
              pageBreakBefore: false,
            },
          ],
        },
      });
      renderPage();

      const warning = await screen.findByText(/報告書にないFindingへの参照があります/);
      expect(warning).toHaveTextContent("2件");
      const list = warning.nextElementSibling as HTMLElement;
      expect(
        within(list).getByRole("link", { name: "[未検出] クロスサイト・スクリプティング" }),
      ).toHaveAttribute("href", "/findings/102/edit");
      expect(within(list).getByRole("link", { name: "報告書の構成の文章" })).toBeInTheDocument();
      expect(screen.queryByText(/テンプレートの穴埋めの記号が残っています/)).toBeNull();
      expect(screen.getByText("消えた題").closest("a")).toBeNull();
    });

    it("付録の遷移フローの参照は、画面と同じくラベルの文字にする", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        appendix: {
          ...(mockFullReport.appendix as ReportAppendix),
          flows: [
            {
              id: 1,
              name: "購入",
              steps: [{ content: "[フローの題](finding:101)", endpoint: null, role: null }],
              items: [],
            },
          ],
        },
      });
      renderPage();
      expect((await screen.findByText("フローの題")).closest("a")).toBeNull();
    });

    it("報告書に出ない欄の参照は警告しない", async () => {
      vi.mocked(reportsApi.fetchDomainReportApi).mockResolvedValue({
        ...mockFullReport,
        findings: [found, { ...notFound, solutions: "[消えた題](finding:9)" }],
      });
      renderPage();
      await screen.findByText("1. SQL Injection");
      expect(screen.queryByText(/報告書にないFindingへの参照があります/)).toBeNull();
    });
  });
});
