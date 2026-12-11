// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../../shared/components/toast";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as findingApi from "../findings/api";
import * as perspectiveApi from "../perspectives/api";
import { DeletedItemsPage } from "./pages/deleted-items-page";

/** 行末のメニューから復元を選ぶ。target は「種別 名前」 */
const chooseRestore = async (target: string) => {
  await openMenu(`${target} の操作`);
  fireEvent.click(await screen.findByRole("menuitem", { name: "復元" }));
};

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

vi.mock("../domains/api", () => ({
  fetchDomainsApi: vi.fn(),
  fetchDomainOptionsApi: vi.fn().mockResolvedValue([]),
  fetchDomainApi: vi.fn(),
  createDomainApi: vi.fn(),
  updateDomainApi: vi.fn(),
  deleteDomainApi: vi.fn(),
  bulkDeleteDomainsApi: vi.fn(),
  bulkRestoreDomainsApi: vi.fn(),
  restoreDomainApi: vi.fn(),
}));

vi.mock("../findings/api", () => ({
  fetchFindingsApi: vi.fn(),
  fetchDomainFindingsApi: vi.fn(),
  fetchFindingApi: vi.fn(),
  createFindingApi: vi.fn(),
  updateFindingApi: vi.fn(),
  progressFindingApi: vi.fn(),
  assignFindingApi: vi.fn(),
  assignReviewerApi: vi.fn(),
  deleteFindingApi: vi.fn(),
  restoreFindingApi: vi.fn(),
}));

vi.mock("../perspectives/api", () => ({
  fetchPerspectivesApi: vi.fn(),
  restorePerspectiveApi: vi.fn(),
}));

const mockDeletedDomains: domainApi.Domain[] = [
  {
    id: 1,
    name: "Deleted Domain A",
    description: "Scope A",
    url: "https://deleted-a.com",
    startDate: "2026-09-01T00:00:00.000Z",
    endDate: "2026-09-10T00:00:00.000Z",
    surveyItems: ["Web診断"],
    attributeIds: [],
    createdAt: "2026-09-01T00:00:00.000Z",
    deleted: true,
    deletedAt: "2026-09-02T12:00:00.000Z",
  },
  {
    id: 2,
    name: "Active Domain B",
    description: "Scope B",
    url: "https://active-b.com",
    startDate: "2026-09-01T00:00:00.000Z",
    endDate: "2026-09-10T00:00:00.000Z",
    surveyItems: [],
    attributeIds: [],
    createdAt: "2026-09-01T00:00:00.000Z",
    deleted: false,
    deletedAt: null,
  },
];

const mockDeletedFindings: findingApi.FindingListItem[] = [
  {
    id: 10,
    title: "Deleted Finding X",
    domainId: 1,
    assignedUserId: 1,
    reviewerUserId: null,
    status: "WIP",
    notFound: false,
    severity: "高",
    feasibility: "高",
    riskLevel: "緊急",
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-02T00:00:00.000Z",
    deleted: true,
    deletedAt: "2026-09-03T15:30:00.000Z",
    domain: { id: 1, name: "Deleted Domain A", deleted: true },
    assignedUser: null,
    reviewerUser: null,
  },
];

const renderPage = (type: "domains" | "findings" | "perspectives" = "domains") =>
  renderWithProviders(
    <Routes>
      <Route path="/admin/deleted-items/:type" element={<DeletedItemsPage />} />
    </Routes>,
    { route: `/admin/deleted-items/${type}` },
  );

describe("DeletedItemsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([mockDeletedDomains[0]]));
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mockDeletedFindings));
  });

  it("種別ごとのタブで削除済みだけを問い合わせ、名前を詳細へのリンクにし、復元を行末のメニューに入れる", async () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "削除済みアイテム" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ドメイン" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Finding" })).toHaveAttribute(
      "href",
      "/admin/deleted-items/findings",
    );
    expect(await screen.findByRole("link", { name: "Deleted Domain A" })).toHaveAttribute(
      "href",
      "/domains/1",
    );
    // 同名の項目を見分けるため ID の列を出す
    expect(screen.getByRole("columnheader", { name: "ID" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Deleted Domain A/ })).toHaveTextContent(/^1/);
    expect(domainApi.fetchDomainsApi).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "deletedAt", order: "desc" }),
      { deleted: "only" },
    );
    expect(findingApi.fetchFindingsApi).not.toHaveBeenCalled();
    await openMenu("ドメイン Deleted Domain A の操作");
    expect(await screen.findByRole("menuitem", { name: "復元" })).toBeInTheDocument();
  });

  it("Finding のタブでは削除済みの Finding を一覧する", async () => {
    renderPage("findings");

    expect(await screen.findByRole("link", { name: "Deleted Finding X" })).toHaveAttribute(
      "href",
      "/findings/10",
    );
    expect(screen.getByRole("row", { name: /Deleted Finding X/ })).toHaveTextContent(/^10/);
    expect(findingApi.fetchFindingsApi).toHaveBeenCalledWith(expect.anything(), {
      deleted: "only",
    });
  });

  it("確認したらドメインを復元する", async () => {
    vi.mocked(domainApi.restoreDomainApi).mockResolvedValue({
      ...mockDeletedDomains[0],
      deleted: false,
      deletedAt: null,
    });
    renderPage();

    await chooseRestore("ドメイン Deleted Domain A");
    await answerConfirm("ドメイン「Deleted Domain A」を復元してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(domainApi.restoreDomainApi).toHaveBeenCalledWith(1);
      expect(toast.success).toHaveBeenCalledWith("ドメインを復元しました");
    });
  });

  it("診断観点のタブでは削除済みの診断観点を一覧し、確認したら復元する", async () => {
    const deleted = {
      id: 7,
      title: "削除済み診断観点",
      category: "認証",
      target: "ENDPOINT" as const,
      appliesToMethods: [],
      attributeIds: [],
      defaultTemplateId: null,
      domain: null,
      sortOrder: 0,
      deleted: true,
      deletedAt: "2026-09-03T15:30:00.000Z",
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-03T15:30:00.000Z",
    };
    vi.mocked(perspectiveApi.fetchPerspectivesApi).mockResolvedValue(listResponse([deleted]));
    vi.mocked(perspectiveApi.restorePerspectiveApi).mockResolvedValue({
      ...deleted,
      description: "",
      procedure: "",
      remediation: "",
      references: [],
      deleted: false,
      deletedAt: null,
    });
    renderPage("perspectives");

    expect(screen.getByRole("link", { name: "診断観点" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("link", { name: "削除済み診断観点" })).toHaveAttribute(
      "href",
      "/perspectives/7",
    );
    expect(perspectiveApi.fetchPerspectivesApi).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "deletedAt", order: "desc" }),
      { deleted: "only" },
    );

    await chooseRestore("診断観点 削除済み診断観点");
    await answerConfirm("診断観点「削除済み診断観点」を復元してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(perspectiveApi.restorePerspectiveApi).toHaveBeenCalledWith(7);
      expect(toast.success).toHaveBeenCalledWith("診断観点を復元しました");
    });
  });

  it("選んだ行をまとめて確認のうえ復元し、復元した件数を通知する", async () => {
    vi.mocked(domainApi.bulkRestoreDomainsApi).mockResolvedValue({ restoredIds: [1] });
    renderPage();
    await screen.findByRole("link", { name: "Deleted Domain A" });

    fireEvent.click(screen.getByRole("checkbox", { name: "Deleted Domain A を選択" }));
    const bar = screen.getByRole("group", { name: "選択したドメインの一括操作" });
    fireEvent.click(within(bar).getByRole("button", { name: "復元" }));
    await answerConfirm("ドメイン「Deleted Domain A」を復元してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(domainApi.bulkRestoreDomainsApi).toHaveBeenCalledWith([1]);
      expect(toast.success).toHaveBeenCalledWith("1件のドメインを復元しました");
    });
  });

  it("4件以上をまとめて復元するときは、題名に件数を書き、本文に名前を並べる", async () => {
    const names = ["D1", "D2", "D3", "D4"];
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(
      listResponse(names.map((name, i) => ({ ...mockDeletedDomains[0], id: i + 1, name }))),
    );
    renderPage();
    await screen.findByRole("link", { name: "D4" });

    for (const name of names) {
      fireEvent.click(screen.getByRole("checkbox", { name: `${name} を選択` }));
    }
    const bar = screen.getByRole("group", { name: "選択したドメインの一括操作" });
    fireEvent.click(within(bar).getByRole("button", { name: "復元" }));
    const dialog = await screen.findByRole("dialog", {
      name: "選択した4件のドメインを復元してもよろしいですか？",
    });
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(names);
  });

  it("確認を取り消したら復元しない", async () => {
    renderPage();

    await chooseRestore("ドメイン Deleted Domain A");
    await answerConfirm(/Deleted Domain A/, "cancel");
    expect(domainApi.restoreDomainApi).not.toHaveBeenCalled();
  });

  it("Finding の復元に失敗したら通知する", async () => {
    vi.mocked(findingApi.restoreFindingApi).mockRejectedValue(new Error("Finding復元エラー"));
    renderPage("findings");

    await chooseRestore("Finding Deleted Finding X");
    await answerConfirm("Finding「Deleted Finding X」を復元してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Findingの復元に失敗しました", {
        description: "Finding復元エラー",
      });
    });
  });

  it("削除済みが無ければ空の表示、取得に失敗したら空と見せずにエラーを示す", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse([]));
    const { unmount } = renderPage("findings");
    expect(await screen.findByText("削除されたFindingはありません。")).toBeInTheDocument();
    unmount();

    vi.mocked(domainApi.fetchDomainsApi).mockRejectedValue(new Error("ネットワークエラー"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "削除済みドメインの取得に失敗しました: ネットワークエラー",
    );
    expect(screen.getByRole("button", { name: "再試行" })).toBeInTheDocument();
    expect(screen.queryByText("削除されたドメインはありません。")).not.toBeInTheDocument();
  });
});
