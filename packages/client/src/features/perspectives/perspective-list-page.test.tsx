// @vitest-environment jsdom
import type { PerspectiveListItem } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as categoriesApi from "../../shared/api/perspective-categories";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as perspectiveApi from "./api";
import { PerspectiveListPage } from "./pages/perspective-list-page";

vi.mock("../../shared/components/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  fetchPerspectivesApi: vi.fn(),
  fetchPerspectiveApi: vi.fn(),
  deletePerspectiveApi: vi.fn(),
  bulkDeletePerspectivesApi: vi.fn(),
  bulkRestorePerspectivesApi: vi.fn(),
  exportPerspectivesApi: vi.fn(),
  importPerspectivesApi: vi.fn(),
}));

vi.mock("../../shared/api/perspective-categories", () => ({
  fetchPerspectiveCategoriesApi: vi.fn(),
}));

const items: PerspectiveListItem[] = [
  {
    id: 1,
    title: "反射型 XSS",
    category: "入力値検証",
    target: "ENDPOINT",
    appliesToMethods: ["GET", "POST"],
    attributeIds: [],
    defaultTemplateId: null,
    domain: null,
    sortOrder: 10,
    deleted: false,
    deletedAt: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
  },
  {
    id: 2,
    title: "CSRF",
    category: "",
    target: "ENDPOINT",
    appliesToMethods: [],
    attributeIds: [],
    defaultTemplateId: null,
    domain: null,
    sortOrder: 20,
    deleted: false,
    deletedAt: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
  },
];

const loginAs = (isAdmin: boolean) => {
  localStorage.setItem("riskarm_token", "token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: isAdmin ? "admin" : "member", isAdmin },
  });
};

describe("PerspectiveListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(perspectiveApi.fetchPerspectivesApi).mockResolvedValue(listResponse(items));
    vi.mocked(categoriesApi.fetchPerspectiveCategoriesApi).mockResolvedValue([
      "入力値検証",
      "認証",
    ]);
  });

  it("表示順で一覧し、未指定のメソッドはすべてと示す。一般ユーザーには削除を出さない", async () => {
    loginAs(false);
    renderWithProviders(<PerspectiveListPage />, { route: "/perspectives" });

    // タイトルのリンクは詳細ページを指す。パネルは行の余白で開く
    expect(await screen.findByRole("link", { name: "反射型 XSS" })).toHaveAttribute(
      "href",
      "/perspectives/1",
    );
    expect(screen.getByRole("row", { name: /反射型 XSS/ })).toHaveTextContent("GET, POST");
    expect(screen.getByRole("row", { name: /CSRF/ })).toHaveTextContent("すべて");
    expect(screen.getByRole("link", { name: "診断観点を作成" })).toHaveAttribute(
      "href",
      "/perspectives/add",
    );
    expect(perspectiveApi.fetchPerspectivesApi).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "sortOrder", order: "asc" }),
      { category: undefined },
    );
    await openMenu("診断観点 CSRF の操作");
    expect(await screen.findByRole("menuitem", { name: "編集" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
  });

  it("分類の列で検索すると1ページ目から問い合わせる", async () => {
    loginAs(false);
    renderWithProviders(<PerspectiveListPage />, { route: "/perspectives?page=2" });

    const select = await screen.findByRole("combobox", { name: "分類で検索" });
    await within(select).findByRole("option", { name: "認証" });
    fireEvent.change(select, { target: { value: "認証" } });

    await waitFor(() => {
      expect(perspectiveApi.fetchPerspectivesApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, filters: { category: "認証" } }),
        {},
      );
    });
  });

  it("行を押すとパネルを開き、ページで開くと編集へ移れる", async () => {
    loginAs(false);
    vi.mocked(perspectiveApi.fetchPerspectiveApi).mockResolvedValue({
      ...items[0],
      description: "入力値がそのまま出力される",
      procedure: "",
      remediation: "",
      references: [],
    } as unknown as Awaited<ReturnType<typeof perspectiveApi.fetchPerspectiveApi>>);
    renderWithProviders(<PerspectiveListPage />, { route: "/perspectives" });

    const row = await screen.findByRole("row", { name: /反射型 XSS/ });
    fireEvent.click(within(row).getByText("GET, POST"));
    const panel = await screen.findByRole("complementary", { name: "反射型 XSS" });
    expect(await within(panel).findByText("入力値がそのまま出力される")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "ページで開く" })).toHaveAttribute(
      "href",
      "/perspectives/1",
    );
    expect(within(panel).getByRole("link", { name: "編集" })).toHaveAttribute(
      "href",
      "/perspectives/1/edit",
    );
  });

  it("管理者は確認のうえ削除でき、開いていたパネルは削除済みの表示になる", async () => {
    loginAs(true);
    const detail = { ...items[1], description: "", procedure: "", remediation: "", references: [] };
    vi.mocked(perspectiveApi.fetchPerspectiveApi).mockResolvedValue(
      detail as unknown as Awaited<ReturnType<typeof perspectiveApi.fetchPerspectiveApi>>,
    );
    vi.mocked(perspectiveApi.deletePerspectiveApi).mockImplementation(async () => {
      vi.mocked(perspectiveApi.fetchPerspectiveApi).mockResolvedValue({
        ...detail,
        deleted: true,
      } as unknown as Awaited<ReturnType<typeof perspectiveApi.fetchPerspectiveApi>>);
      return { success: true, id: 2 };
    });
    renderWithProviders(<PerspectiveListPage />, { route: "/perspectives?perspective=2" });
    const panel = await screen.findByRole("complementary", { name: "CSRF" });
    expect(await within(panel).findByRole("link", { name: "編集" })).toBeInTheDocument();

    await openMenu("診断観点 CSRF の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm("診断観点「CSRF」を削除してもよろしいですか？", "confirm");

    await waitFor(() => expect(perspectiveApi.deletePerspectiveApi).toHaveBeenCalledWith(2));
    await waitFor(() =>
      expect(within(panel).queryByRole("link", { name: "編集" })).not.toBeInTheDocument(),
    );
  });
});
