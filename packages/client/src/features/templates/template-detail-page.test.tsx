// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../../shared/components/toast";
import { answerConfirm, openMenu, renderWithProviders } from "../../test/test-utils";
import * as attributesApi from "../attributes/api";
import * as authApi from "../auth/api";
import * as templateApi from "./api";
import { TemplateDetailPage } from "./pages/template-detail-page";

vi.mock("../../shared/components/toast", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  fetchTemplatesApi: vi.fn(),
  fetchTemplateOptionsApi: vi.fn().mockResolvedValue([]),
  fetchTemplateApi: vi.fn(),
  fetchTemplateJsonApi: vi.fn(),
  createTemplateApi: vi.fn(),
  updateTemplateApi: vi.fn(),
  deleteTemplateApi: vi.fn(),
  bulkDeleteTemplatesApi: vi.fn(),
  bulkRestoreTemplatesApi: vi.fn(),
}));

const mockTemplate: templateApi.Template = {
  id: 1,
  title: "SQL Injection Template",
  notFound: false,
  severity: "高",
  feasibility: "高",
  riskLevel: "緊急",
  severityReason: "DB改ざんの危険",
  feasibilityReason: "ツールで容易に実行可能",
  description: "SQLインジェクション脆弱性です",
  reproductionSteps: ["1. ' OR 1=1 -- を送信"],
  solutions: "プレースホルダを使用してください",
  otherRemarks: "補足情報です",
  references: [{ title: "SQL Injection", url: "https://owasp.org/sqli", publisher: "OWASP" }],
  category: "",
  attributeIds: [],
  deleted: false,
  deletedAt: null,
};

describe("TemplateDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders template details for general member without delete button", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue(mockTemplate);

    renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "SQL Injection Template" }),
      ).toBeInTheDocument();
      expect(screen.getByText("DB改ざんの危険")).toBeInTheDocument();
      expect(screen.getByText("ツールで容易に実行可能")).toBeInTheDocument();
      expect(screen.getByText("SQLインジェクション脆弱性です")).toBeInTheDocument();
      expect(screen.getByText("1. ' OR 1=1 -- を送信")).toBeInTheDocument();
      expect(screen.getByText("プレースホルダを使用してください")).toBeInTheDocument();
      expect(screen.getByText("補足情報です")).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "SQL Injection（OWASP）（新しいタブで開く）" }),
      ).toBeInTheDocument();
    });

    expect(
      screen.getByRole("heading", { level: 1, name: "SQL Injection Template" }),
    ).toBeInTheDocument();
    for (const heading of ["再現手順", "参考文献"]) {
      expect(screen.getByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
    }
    const info = screen.getByRole("complementary", { name: "テンプレートの情報" });
    for (const term of ["危険度", "被害度", "実現度", "分類", "属性"]) {
      expect(within(info).getByText(term).tagName).toBe("DT");
    }
    // 被害度・実現度は一覧と同じく段階の色で示す
    expect(
      screen
        .getAllByText("高")
        .map((el) => el.className)
        .filter((name) => /text-(severity|feasibility)-/.test(name)),
    ).toEqual([
      expect.stringContaining("text-severity-high-text"),
      expect.stringContaining("text-feasibility-high-text"),
    ]);
    expect(screen.getByRole("link", { name: "テンプレート" })).toHaveAttribute(
      "href",
      "/templates",
    );
    expect(screen.getByRole("link", { name: "編集" })).toHaveAttribute("href", "/templates/1/edit");
    await openMenu("その他の操作");
    expect(await screen.findByRole("menuitem", { name: "更新履歴" })).toHaveAttribute(
      "href",
      "/templates/1/history",
    );
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
  });

  it("削除済みのテンプレートは管理者にも削除済みと示し、編集と削除を出さない", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({
      ...mockTemplate,
      deleted: true,
      deletedAt: "2026-11-01T00:00:00.000Z",
    });

    renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/1" },
    );

    expect(await screen.findByText("このテンプレートは削除されています")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "編集" })).not.toBeInTheDocument();
    await openMenu("その他の操作");
    expect(await screen.findByRole("menuitem", { name: "更新履歴" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
  });

  it("分類と属性を右の列に示し、無ければ「-」にする", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(attributesApi.fetchAttributesApi).mockResolvedValue([
      { id: 1, name: "AWS", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
      { id: 2, name: "GCP", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
    ]);
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({
      ...mockTemplate,
      category: "入力値の検証",
      attributeIds: [1],
    });
    const { unmount } = renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/1" },
    );
    const info = await screen.findByRole("complementary", { name: "テンプレートの情報" });
    expect(within(info).getByText("分類").nextElementSibling).toHaveTextContent("入力値の検証");
    await waitFor(() =>
      expect(within(info).getByText("属性").nextElementSibling).toHaveTextContent("AWS"),
    );
    expect(within(info).queryByText("GCP")).not.toBeInTheDocument();
    unmount();

    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue(mockTemplate);
    renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/1" },
    );
    const empty = await screen.findByRole("complementary", { name: "テンプレートの情報" });
    expect(within(empty).getByText("分類").nextElementSibling).toHaveTextContent(/^-$/);
    expect(within(empty).getByText("属性").nextElementSibling).toHaveTextContent(/^-$/);
  });

  it("未検出用テンプレートは見出しに [未検出用] を付けて示す", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({ ...mockTemplate, notFound: true });

    renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/1" },
    );

    expect(
      await screen.findByRole("heading", { name: "[未検出用] SQL Injection Template" }),
    ).toBeInTheDocument();
    // 一覧と同じく、未検出では被害度・実現度を評価しない
    expect(screen.getByText("被害度").nextElementSibling).toHaveTextContent("-");
    expect(screen.getByText("実現度").nextElementSibling).toHaveTextContent("-");
  });

  it("renders every text field as Markdown, same as the report", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({
      ...mockTemplate,
      severityReason: "**深刻度理由**",
      feasibilityReason: "**可能性理由**",
      reproductionSteps: ["**手順本文**"],
      otherRemarks: "**備考本文**",
    });
    renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/1" },
    );

    for (const text of ["深刻度理由", "可能性理由", "手順本文", "備考本文"]) {
      expect((await screen.findByText(text)).tagName).toBe("STRONG");
    }
  });

  it("shows delete button for admin and executes delete when confirmed", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue(mockTemplate);
    vi.mocked(templateApi.deleteTemplateApi).mockResolvedValue({ success: true, id: 1 });

    renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "SQL Injection Template" }),
      ).toBeInTheDocument();
    });

    await openMenu("その他の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm(
      "テンプレート「SQL Injection Template」を削除してもよろしいですか？",
      "confirm",
    );
    await waitFor(() => {
      expect(templateApi.deleteTemplateApi).toHaveBeenCalledWith(1);
      expect(toast.success).toHaveBeenCalledWith("テンプレートを削除しました");
    });
  });

  it("renders error state when template fetch fails", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplateApi).mockRejectedValue(
      new Error("テンプレートが存在しません"),
    );

    renderWithProviders(
      <Routes>
        <Route path="/templates/:id" element={<TemplateDetailPage />} />
      </Routes>,
      { route: "/templates/999" },
    );

    await waitFor(() => {
      expect(screen.getByText("テンプレートが存在しません")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "テンプレートに戻る" })).toBeInTheDocument();
    });
  });
});
