// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildReportSetting } from "../../test/fixtures";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as reportsApi from "./api";
import { FindingReportPreviewPage } from "./pages/finding-report-preview-page";
import { reportToolbarLabels } from "./test-toolbar";
import type { FindingReportData } from "./types";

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
}));

const mockFindingReport: FindingReportData = {
  title: "脆弱性診断結果_Single Target",
  finding: {
    id: 50,
    title: "SQL Injection Flaw",
    domainId: 5,
    assignedUserId: 1,
    reviewerUserId: 2,
    status: "COMPLETED",
    notFound: false,
    severity: "高",
    feasibility: "中",
    riskLevel: "高",
    severityReason: "情報漏洩リスク",
    feasibilityReason: "パラメータ経由で再現可能",
    locations: [
      {
        endpointId: 1,
        method: "POST",
        origin: "https://example.com",
        path: "/api/search",
        parameter: "keyword",
        role: null,
      },
    ],
    description: "検索APIにおけるSQLインジェクション",
    reproductionSteps: ["1. POSTリクエスト送信"],
    solutions: "パラメータバインドを使用すること",
    otherRemarks: "特になし",
    references: [{ title: "SQLi", url: "https://example.com/sqli" }],
    flows: [],
    deleted: false,
    domain: {
      id: 5,
      name: "Single Target",
      description: "ドメイン説明",
      url: "https://single.target",
      startDate: "2026-09-01",
      endDate: "2026-09-10",
      surveyItems: [],
    },
  },
  settings: buildReportSetting(),
};

describe("FindingReportPreviewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.print = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders loading state initially", () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockReturnValue(new Promise(() => {}));

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText("Findingの報告書を生成中...")).toBeInTheDocument();
  });

  it("renders error state when API fails", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockRejectedValue(
      new Error("Findingデータ取得エラー"),
    );

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("報告書の取得に失敗しました");
      expect(screen.getByText("Findingデータ取得エラー")).toBeInTheDocument();
    });
    expect(document.querySelector("[data-report-error]")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "報告書の取得に失敗しました",
    );
    expect(screen.getByRole("link", { name: "Findingの詳細に戻る" })).toHaveAttribute(
      "href",
      "/findings/50",
    );
    expect(screen.getByRole("button", { name: "再試行" })).toBeInTheDocument();
  });

  it("読み込み中のツールバーに、読み込み後と同じ操作が同じ順に並ぶ", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    let resolveReport: (data: FindingReportData) => void = () => {};
    vi.mocked(reportsApi.fetchFindingReportApi).mockReturnValue(
      new Promise((resolve) => {
        resolveReport = resolve;
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    await screen.findByRole("status");
    const loading = reportToolbarLabels();
    resolveReport(mockFindingReport);
    await screen.findByRole("link", { name: "Findingの詳細に戻る" });
    expect(reportToolbarLabels()).toEqual(loading);
  });

  it("renders single finding report with assessment and details successfully", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue(mockFindingReport);

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    await waitFor(() => {
      expect(screen.getByText("1. SQL Injection Flaw")).toBeInTheDocument();
      expect(screen.getByText("発生箇所")).toBeInTheDocument();
      expect(screen.getByText("https://example.com/api/search")).toBeInTheDocument();
      expect(screen.getByText("keyword")).toBeInTheDocument();
      expect(screen.getByText("説明")).toBeInTheDocument();
      expect(screen.getByText("検索APIにおけるSQLインジェクション")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "対策方法" })).toBeInTheDocument();
      expect(screen.getByText("パラメータバインドを使用すること")).toBeInTheDocument();

      const assessment = document.querySelector(".report-assessment");
      expect(assessment).toHaveTextContent("危険度高");
      expect(assessment).toHaveTextContent("被害度高");
      expect(assessment).toHaveTextContent("実現度中");
      expect(screen.getByRole("link", { name: /対策方法/ })).toHaveAttribute(
        "href",
        "#remediation-50",
      );
      expect(document.getElementById("remediation-50")).not.toBeNull();
    });
    // 紙面の題名は h2 にし、画面の h1 はツールバーの題名の 1 つだけにする
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "SQL Injection Flaw (脆弱性診断結果_Single Target)",
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("1. SQL Injection Flaw");
  });

  it("空の再現手順は表示せず、すべて空なら見出しも出さない", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    const withSteps = (reproductionSteps: string[]) => ({
      ...mockFindingReport,
      finding: { ...mockFindingReport.finding, reproductionSteps },
    });
    const renderReport = () =>
      renderWithProviders(
        <Routes>
          <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
        </Routes>,
        { route: "/findings/50/report" },
      );

    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue(withSteps(["", "手順A", " "]));
    const { unmount } = renderReport();
    const heading = await screen.findByText("再現手順");
    expect(heading.closest("section")?.querySelectorAll("li")).toHaveLength(1);
    unmount();

    // 画面や API で再現手順を入力しなかった Finding は [""] で保存される
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue(withSteps([""]));
    renderReport();
    await screen.findByText("説明");
    expect(screen.queryByText("再現手順")).not.toBeInTheDocument();
  });

  it("対策方法が空のときは存在しない対策へのリンクを出さない", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue({
      ...mockFindingReport,
      finding: { ...mockFindingReport.finding, solutions: " " },
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );
    await screen.findByText("1. SQL Injection Flaw");
    expect(screen.queryByRole("link", { name: /対策方法/ })).toBeNull();
    expect(document.getElementById("remediation-50")).toBeNull();
  });

  it("目次からたどれるよう Finding のブロックに id を持つ", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue(mockFindingReport);

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    await waitFor(() => {
      expect(document.querySelector("#finding-50")).not.toBeNull();
    });
  });

  it("未検出の Finding は被害度・実現度と対策方法を出さず、「調査箇所」と示す", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    const notFoundReport: FindingReportData = {
      ...mockFindingReport,
      finding: {
        ...mockFindingReport.finding,
        id: 51,
        title: "XSS 調査結果",
        notFound: true,
        riskLevel: "その他",
        severity: "その他",
        feasibility: "不可",
        severityReason: "",
        feasibilityReason: "",
        solutions: "",
      },
    };
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue(notFoundReport);

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/51/report" },
    );

    await waitFor(() => {
      expect(screen.getByText("1. [未検出] XSS 調査結果")).toBeInTheDocument();
      expect(screen.getByText("調査箇所")).toBeInTheDocument();
      expect(screen.queryByText("発生箇所")).not.toBeInTheDocument();
      expect(screen.queryByText("実現度")).not.toBeInTheDocument();
      expect(screen.queryByText("被害度")).not.toBeInTheDocument();
      expect(screen.queryByText("対策方法")).not.toBeInTheDocument();
    });
  });

  it("描画できたら目印を付け、PDFダウンロードは Finding 単体の PDF を取得する", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue(mockFindingReport);
    vi.mocked(reportsApi.fetchFindingReportPdfApi).mockReturnValue(new Promise(() => {}));

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    const button = await screen.findByRole("button", { name: "PDFダウンロード" });
    expect(document.querySelector("[data-report-ready]")).not.toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(reportsApi.fetchFindingReportPdfApi).toHaveBeenCalledWith(50));
  });

  it("印刷はブラウザの印刷を開き、戻るは Finding の詳細へ移る", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue(mockFindingReport);

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    expect(await screen.findByRole("link", { name: "Findingの詳細に戻る" })).toHaveAttribute(
      "href",
      "/findings/50",
    );
    fireEvent.click(screen.getByRole("button", { name: "印刷" }));
    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it("穴埋めの記号が残っていれば Finding の編集画面へのリンク付きで警告する", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue({
      ...mockFindingReport,
      finding: { ...mockFindingReport.finding, description: "!!TODO!!" },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
      </Routes>,
      { route: "/findings/50/report" },
    );

    const warning = await screen.findByText(/テンプレートの穴埋めの記号が残っています/);
    const box = warning.closest("[role=status]") as HTMLElement;
    expect(screen.getByRole("link", { name: "SQL Injection Flaw" })).toHaveAttribute(
      "href",
      "/findings/50/edit",
    );
    expect(box).toContainElement(screen.getByRole("link", { name: "SQL Injection Flaw" }));
  });

  it("削除済みの Finding の穴埋めの記号は、編集できないので詳細へリンクする", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 9, username: "admin", isAdmin: true },
    });
    const finding = { ...mockFindingReport.finding, solutions: "!!TODO!!" };
    const renderReport = () =>
      renderWithProviders(
        <Routes>
          <Route path="/findings/:findingId/report" element={<FindingReportPreviewPage />} />
        </Routes>,
        { route: "/findings/50/report" },
      );
    const link = () => screen.getByRole("link", { name: "SQL Injection Flaw" });

    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue({
      ...mockFindingReport,
      finding,
    });
    const { unmount } = renderReport();
    await waitFor(() => expect(link()).toHaveAttribute("href", "/findings/50/edit"));
    unmount();

    vi.mocked(reportsApi.fetchFindingReportApi).mockResolvedValue({
      ...mockFindingReport,
      finding: { ...finding, deleted: true },
    });
    renderReport();
    await waitFor(() => expect(link()).toHaveAttribute("href", "/findings/50"));
  });
});
