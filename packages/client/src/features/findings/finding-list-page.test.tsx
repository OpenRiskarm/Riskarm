// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerConfirm,
  chooseInCombobox,
  listResponse,
  openMenu,
  renderWithProviders,
} from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as findingApi from "./api";
import { FindingListPage } from "./pages/finding-list-page";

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

vi.mock("./api", () => ({
  fetchFindingsApi: vi.fn(),
  fetchDomainFindingsApi: vi.fn(),
  fetchFindingApi: vi.fn(),
  createFindingApi: vi.fn(),
  updateFindingApi: vi.fn(),
  deleteFindingApi: vi.fn(),
  progressFindingApi: vi.fn(),
  assignFindingApi: vi.fn(),
  assignReviewerApi: vi.fn(),
}));

vi.mock("../users/api", () => ({
  fetchUserOptionsApi: vi.fn().mockResolvedValue([
    { id: 1, label: "admin" },
    { id: 2, label: "member" },
  ]),
}));

const mockFindings: findingApi.FindingListItem[] = [
  {
    id: 1,
    title: "SQLインジェクション脆弱性",
    domainId: 10,
    assignedUserId: 1,
    reviewerUserId: null,
    status: "WIP",
    notFound: false,
    severity: "高",
    feasibility: "高",
    riskLevel: "緊急",
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    deleted: false,
    deletedAt: null,
    domain: { id: 10, name: "example.com", deleted: false },
    assignedUser: { id: 1, username: "admin", isAdmin: true },
    reviewerUser: null,
  },
];

describe("FindingListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainOptionsApi).mockResolvedValue([
      { id: 10, label: "example.com", url: "" },
    ]);
  });

  it("renders findings list with badges and domain info", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mockFindings));

    renderWithProviders(<FindingListPage />);

    await waitFor(() => {
      expect(screen.getByText("SQLインジェクション脆弱性")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "example.com" })).toBeInTheDocument();
    });

    expect(screen.getByRole("heading", { name: "Finding", level: 1 })).toBeInTheDocument();
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent);
    // 先頭は一括操作の選択の列
    expect(headers).toEqual([
      "",
      "ドメイン",
      "タイトル",
      "危険度",
      "被害度",
      "実現度",
      "担当者",
      "レビュアー",
      "進捗",
      "操作",
    ]);
    // 被害度と実現度も危険度と同じく段階の色で示す
    const row = screen.getByRole("row", { name: /SQLインジェクション脆弱性/ });
    expect(within(row).getByText("緊急")).toBeInTheDocument();
    expect(
      within(row)
        .getAllByText("高")
        .map((el) => el.className),
    ).toEqual([
      expect.stringContaining("text-severity-high-text"),
      expect.stringContaining("text-feasibility-high-text"),
    ]);
    expect(within(row).getByText("診断中")).toBeInTheDocument();
    expect(screen.getByText("admin")).toBeInTheDocument();
    expect(screen.getByText("未割当")).toBeInTheDocument();
  });

  it("ドメインを候補から選ぶと id で1ページ目から問い合わせ、作成の導線を出す。文字で検索したときは出さない", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mockFindings));
    renderWithProviders(<FindingListPage />, { route: "/findings?page=3" });

    await chooseInCombobox(
      await screen.findByRole("button", { name: /^ドメインで検索/ }),
      "example.com",
    );
    await waitFor(() =>
      expect(findingApi.fetchFindingsApi).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 1,
          sort: "id",
          order: "desc",
          filters: { domainId: "10" },
        }),
        {},
      ),
    );
    expect(screen.getByRole("link", { name: "Findingを作成" })).toHaveAttribute(
      "href",
      "/domains/10/findings/add",
    );

    // 入力途中の文字は部分一致で送り、作成先のドメインが決まらないので導線を出さない
    await chooseInCombobox(screen.getByRole("button", { name: /^ドメインで検索/ }), "example");
    await waitFor(() =>
      expect(findingApi.fetchFindingsApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ filters: { domain: "example" } }),
        {},
      ),
    );
    expect(screen.queryByRole("link", { name: "Findingを作成" })).not.toBeInTheDocument();
  });

  it("選択肢に無いドメインの id で検索した URL でも、id を見せずに条件を示して解除できる", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockImplementation(async (params) =>
      listResponse(params.filters?.domainId ? [] : mockFindings),
    );
    renderWithProviders(<FindingListPage />, { route: "/findings?domainId=99" });

    expect(
      await screen.findByRole("button", { name: "ドメインで検索 一覧に無いドメイン" }),
    ).toBeInTheDocument();
    // 削除済みなど、選択肢に無いドメインには作成の導線を出さない
    expect(screen.queryByRole("link", { name: "Findingを作成" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "検索を解除" }));
    expect(await screen.findByText("SQLインジェクション脆弱性")).toBeInTheDocument();
  });

  it("行の余白を押すと一覧の横にパネルを開き、タイトルのリンクは詳細ページを指す", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mockFindings));
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFindings[0],
      locations: [],
      testItems: [],
      flows: [],
      description: "検索欄で SQL が実行される",
    } as unknown as findingApi.Finding);
    renderWithProviders(<FindingListPage />, { route: "/findings?page=1" });

    const row = await screen.findByRole("row", { name: /SQLインジェクション脆弱性/ });
    expect(within(row).getByRole("link", { name: "SQLインジェクション脆弱性" })).toHaveAttribute(
      "href",
      "/findings/1",
    );
    fireEvent.click(within(row).getByText("診断中"));

    const panel = await screen.findByRole("complementary", { name: "SQLインジェクション脆弱性" });
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get("finding")).toBe("1"),
    );
    expect(await within(panel).findByText("検索欄で SQL が実行される")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "ページで開く" })).toHaveAttribute(
      "href",
      "/findings/1",
    );
    expect(within(panel).getByRole("link", { name: "編集" })).toHaveAttribute(
      "href",
      "/findings/1/edit",
    );
    expect(within(panel).getByRole("link", { name: "報告書のプレビュー" })).toHaveAttribute(
      "href",
      "/findings/1/report",
    );
  });

  it("パネルで担当者を選ぶと、その場で保存する", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mockFindings));
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFindings[0],
      locations: [],
      testItems: [],
      flows: [],
      description: "",
      version: 4,
    } as unknown as findingApi.Finding);
    vi.mocked(findingApi.assignFindingApi).mockResolvedValue({
      ...mockFindings[0],
      assignedUserId: 2,
      assignedUser: { id: 2, username: "member", isAdmin: false },
      locations: [],
      testItems: [],
      flows: [],
      description: "",
      version: 5,
    } as unknown as findingApi.Finding);
    renderWithProviders(<FindingListPage />, { route: "/findings?finding=1" });

    const panel = await screen.findByRole("complementary", { name: "SQLインジェクション脆弱性" });
    fireEvent.click(await within(panel).findByRole("button", { name: /^担当者( |$)/ }));
    fireEvent.click(await screen.findByRole("option", { name: "member" }));

    await waitFor(() =>
      expect(findingApi.assignFindingApi).toHaveBeenCalledWith(1, {
        assignedUserId: 2,
        version: 4,
      }),
    );
    expect(await within(panel).findByText("保存しました")).toBeInTheDocument();
  });

  it("行の余白で開くとその行のタイトルへフォーカスを移し、別の行に切り替えて閉じるとその行へ戻す", async () => {
    const second = { ...mockFindings[0], id: 2, title: "XSS脆弱性", status: "COMPLETED" as const };
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(
      listResponse([...mockFindings, second]),
    );
    vi.mocked(findingApi.fetchFindingApi).mockImplementation(
      async (id) =>
        ({
          ...(id === 1 ? mockFindings[0] : second),
          locations: [],
          testItems: [],
          flows: [],
          description: "",
        }) as unknown as findingApi.Finding,
    );
    renderWithProviders(<FindingListPage />, { route: "/findings" });

    // URL が変わっても一覧のセルは作り直さない
    const first = await screen.findByRole("link", { name: "SQLインジェクション脆弱性" });
    fireEvent.click(
      within(screen.getByRole("row", { name: /SQLインジェクション脆弱性/ })).getByText("診断中"),
    );
    await screen.findByRole("complementary", { name: "SQLインジェクション脆弱性" });
    expect(document.activeElement).toBe(first);

    // 開いたまま別の行を押すと、その行のリンクへフォーカスを移してから切り替える
    const row = screen.getByRole("row", { name: /XSS脆弱性/ });
    fireEvent.click(within(row).getByText("レビュー待ち"));
    await screen.findByRole("complementary", { name: "XSS脆弱性" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "XSS脆弱性" })).toHaveFocus();
  });

  it("管理者は一覧から Finding を削除でき、開いていたパネルは削除済みの表示になる", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mockFindings));
    const detail = { ...mockFindings[0], locations: [], testItems: [], flows: [], description: "" };
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue(
      detail as unknown as findingApi.Finding,
    );
    vi.mocked(findingApi.deleteFindingApi).mockImplementation(async () => {
      vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
        ...detail,
        deleted: true,
      } as unknown as findingApi.Finding);
      return { success: true, id: 1 };
    });

    renderWithProviders(<FindingListPage />, { route: "/findings?page=1&finding=1" });
    const panel = await screen.findByRole("complementary", { name: "SQLインジェクション脆弱性" });
    expect(
      await within(panel).findByRole("link", { name: "報告書のプレビュー" }),
    ).toBeInTheDocument();

    await openMenu("Finding SQLインジェクション脆弱性 の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm(
      "Finding「SQLインジェクション脆弱性」を削除してもよろしいですか？",
      "confirm",
    );
    await waitFor(() => {
      expect(findingApi.deleteFindingApi).toHaveBeenCalledWith(1);
    });
    await waitFor(() =>
      expect(
        within(panel).queryByRole("link", { name: "報告書のプレビュー" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("管理者以外の行の操作には削除を出さない", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "member", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mockFindings));

    renderWithProviders(<FindingListPage />);

    await openMenu("Finding SQLインジェクション脆弱性 の操作");
    expect(await screen.findByRole("menuitem", { name: "詳細" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
    // 担当でない Finding は編集できない
    expect(screen.queryByRole("menuitem", { name: "編集" })).not.toBeInTheDocument();
  });

  it("renders empty state when no findings exist", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<FindingListPage />);

    await waitFor(() => {
      expect(screen.getByText("Findingはまだありません。")).toBeInTheDocument();
    });
  });

  it("取得に失敗したら原因のメッセージも示す", async () => {
    vi.mocked(findingApi.fetchFindingsApi).mockRejectedValue(new Error("サーバーに接続できません"));

    renderWithProviders(<FindingListPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Findingの取得に失敗しました: サーバーに接続できません",
    );
  });
});
