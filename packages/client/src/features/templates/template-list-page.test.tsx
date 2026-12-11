// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { toast } from "../../shared/components/toast";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as templateApi from "./api";
import { TemplateListPage } from "./pages/template-list-page";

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
  fetchTemplateCategoriesApi: vi.fn().mockResolvedValue([]),
  fetchTemplateApi: vi.fn(),
  fetchTemplateJsonApi: vi.fn(),
  createTemplateApi: vi.fn(),
  updateTemplateApi: vi.fn(),
  deleteTemplateApi: vi.fn(),
  bulkDeleteTemplatesApi: vi.fn(),
  bulkRestoreTemplatesApi: vi.fn(),
}));

const mockTemplates: templateApi.Template[] = [
  {
    id: 1,
    title: "SQL Injection",
    notFound: false,
    severity: "高",
    feasibility: "高",
    riskLevel: "緊急",
    severityReason: "DB改ざんの恐れ",
    feasibilityReason: "ツールで実行可能",
    description: "SQLi脆弱性",
    reproductionSteps: ["1. ' OR 1=1 --"],
    solutions: "プレースホルダ利用",
    otherRemarks: "",
    references: [],
    category: "",
    attributeIds: [],
    deleted: false,
    deletedAt: null,
  },
  {
    id: 2,
    title: "XSS Finding",
    notFound: true,
    severity: "その他",
    feasibility: "不可",
    riskLevel: "その他",
    severityReason: "",
    feasibilityReason: "",
    description: "問題なし",
    reproductionSteps: [""],
    solutions: "",
    otherRemarks: "",
    references: [],
    category: "",
    attributeIds: [],
    deleted: false,
    deletedAt: null,
  },
];

describe("TemplateListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders template list for general member without delete button", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplatesApi).mockResolvedValue(listResponse(mockTemplates));

    renderWithProviders(<TemplateListPage />, { route: "/templates" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "テンプレート", level: 1 })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "SQL Injection" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "[未検出用] XSS Finding" })).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "テンプレートを作成" })).toHaveAttribute(
      "href",
      "/templates/add",
    );
    for (const header of ["タイトル", "危険度", "被害度", "実現度"]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeInTheDocument();
    }

    // 削除は管理者のみ
    await openMenu("テンプレート SQL Injection の操作");
    expect(await screen.findByRole("menuitem", { name: "編集" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
  });

  it("行を押すとパネルを開き、ページで開くと編集へ移れる", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplatesApi).mockResolvedValue(listResponse(mockTemplates));
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue(
      mockTemplates[0] as templateApi.Template,
    );
    renderWithProviders(<TemplateListPage />, { route: "/templates" });

    expect(await screen.findByRole("link", { name: "SQL Injection" })).toHaveAttribute(
      "href",
      "/templates/1",
    );
    const row = screen.getByRole("row", { name: /SQL Injection/ });
    fireEvent.click(within(row).getByText("緊急"));
    const panel = await screen.findByRole("complementary", { name: "SQL Injection" });
    expect(await within(panel).findByText("プレースホルダ利用")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "ページで開く" })).toHaveAttribute(
      "href",
      "/templates/1",
    );
    expect(within(panel).getByRole("link", { name: "編集" })).toHaveAttribute(
      "href",
      "/templates/1/edit",
    );
  });

  it("管理者は確認のうえ削除でき、開いていたパネルは見つからない表示になる", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(templateApi.fetchTemplatesApi).mockResolvedValue(listResponse(mockTemplates));
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue(
      mockTemplates[0] as templateApi.Template,
    );
    vi.mocked(templateApi.deleteTemplateApi).mockImplementation(async () => {
      vi.mocked(templateApi.fetchTemplateApi).mockRejectedValue(
        new ApiError(404, null, "Not Found"),
      );
      return { success: true, id: 1 };
    });

    renderWithProviders(<TemplateListPage />, { route: "/templates?template=1" });
    const panel = await screen.findByRole("complementary", { name: "SQL Injection" });
    expect(await within(panel).findByText("プレースホルダ利用")).toBeInTheDocument();

    await openMenu("テンプレート SQL Injection の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm("テンプレート「SQL Injection」を削除してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(templateApi.deleteTemplateApi).toHaveBeenCalledWith(1);
      expect(toast.success).toHaveBeenCalledWith("テンプレートを削除しました");
    });
    expect(await within(panel).findByText("テンプレートが見つかりません。")).toBeInTheDocument();
    expect(within(panel).queryByRole("link", { name: "編集" })).not.toBeInTheDocument();
  });

  it("does not execute delete when confirmation is cancelled", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(templateApi.fetchTemplatesApi).mockResolvedValue(listResponse(mockTemplates));

    renderWithProviders(<TemplateListPage />, { route: "/templates" });

    await waitFor(() => {
      expect(screen.getByText("SQL Injection")).toBeInTheDocument();
    });

    await openMenu("テンプレート SQL Injection の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm(/SQL Injection/, "cancel");
    expect(templateApi.deleteTemplateApi).not.toHaveBeenCalled();
  });

  it("shows empty state message when no templates exist", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplatesApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<TemplateListPage />, { route: "/templates" });

    await waitFor(() => {
      expect(screen.getByText("テンプレートはまだありません。")).toBeInTheDocument();
    });
  });
});
