// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import { ApiError } from "../../shared/api/client";
import { buildDomain, buildTestMatrix } from "../../test/fixtures";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as findingApi from "../findings/api";
import * as testItemApi from "../test-items/api";
import * as domainApi from "./api";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("../test-items/api", () => ({
  fetchTestMatrixApi: vi.fn(),
  fetchTestItemApi: vi.fn(),
  updateTestItemApi: vi.fn(),
}));

vi.mock("../users/api", () => ({ fetchUserOptionsApi: vi.fn().mockResolvedValue([]) }));

vi.mock("../findings/api", () => ({
  fetchFindingsApi: vi.fn(),
  fetchDomainFindingsApi: vi.fn(),
  deleteFindingApi: vi.fn(),
}));

const loginAs = (isAdmin: boolean) =>
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: isAdmin ? "admin" : "member", isAdmin },
  });

const relatedFinding: findingApi.FindingListItem = {
  id: 5,
  title: "反射型XSS",
  domainId: 1,
  notFound: false,
  status: "WIP",
  severity: "高",
  feasibility: "中",
  riskLevel: "高",
  assignedUserId: null,
  reviewerUserId: null,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  deleted: false,
  deletedAt: null,
  domain: { id: 1, name: "Production System", deleted: false },
  assignedUser: null,
  reviewerUser: null,
};

vi.mock("./api", () => ({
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

const mockDomain = buildDomain();

describe("DomainDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(findingApi.fetchDomainFindingsApi).mockResolvedValue(listResponse([]));
    loginAs(false);
    vi.mocked(testItemApi.fetchTestMatrixApi).mockResolvedValue(buildTestMatrix());
  });

  it("管理者はドメイン詳細からドメインを削除でき、一覧へ戻る", async () => {
    loginAs(true);
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(domainApi.deleteDomainApi).mockResolvedValue({ success: true, id: 1 });

    renderWithProviders(
      <Routes>
        {domainDetailRoutes()}
        <Route path="/domains" element={<p>domain list</p>} />
      </Routes>,
      { route: "/domains/1" },
    );

    fireEvent.pointerDown(await screen.findByRole("button", { name: "その他の操作" }), {
      button: 0,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm("ドメイン「Production System」を削除してもよろしいですか？", "confirm");
    expect(await screen.findByText("domain list")).toBeInTheDocument();
    expect(domainApi.deleteDomainApi).toHaveBeenCalledWith(1);
  });

  it("管理者は関連Findingを行ごとに削除できる", async () => {
    loginAs(true);
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(findingApi.fetchDomainFindingsApi).mockResolvedValue(listResponse([relatedFinding]));
    vi.mocked(findingApi.deleteFindingApi).mockResolvedValue({ success: true, id: 5 });

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/1/findings" });

    expect(await screen.findByRole("columnheader", { name: "操作" })).toBeInTheDocument();
    await openMenu("Finding 反射型XSS の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm(/反射型XSS/, "confirm");

    await waitFor(() => {
      expect(findingApi.deleteFindingApi).toHaveBeenCalledWith(5);
    });
  });

  it("管理者以外には削除ボタンを出さない", async () => {
    loginAs(false);
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(findingApi.fetchDomainFindingsApi).mockResolvedValue(listResponse([relatedFinding]));

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/1/findings" });

    await screen.findByRole("link", { name: "反射型XSS" });
    await openMenu("Finding 反射型XSS の操作");
    expect(await screen.findByRole("menuitem", { name: "詳細" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
    // ドメインの削除を入れる見出しの「…」も出さない
    expect(screen.queryByRole("button", { name: "その他の操作" })).not.toBeInTheDocument();
  });

  it("関連Findingを発生箇所で検索すると、location の条件で1ページ目から問い合わせる", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(findingApi.fetchDomainFindingsApi).mockResolvedValue(listResponse([relatedFinding]));

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, {
      route: "/domains/1/findings?page=2",
    });

    fireEvent.change(await screen.findByRole("searchbox", { name: "発生箇所で検索" }), {
      target: { value: "/login" },
    });
    await waitFor(() =>
      expect(findingApi.fetchDomainFindingsApi).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          page: 1,
          filters: expect.objectContaining({ location: "/login" }),
        }),
      ),
    );
  });

  it("関連Findingの表に発生箇所のメソッドとパスを並び順で出す", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(findingApi.fetchDomainFindingsApi).mockResolvedValue(
      listResponse([
        {
          ...relatedFinding,
          locations: [
            { method: "POST", path: "/login" },
            { method: "GET", path: "/search" },
          ],
        },
      ]),
    );

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/1/findings" });

    expect(await screen.findByRole("columnheader", { name: "発生箇所" })).toBeInTheDocument();
    // 先頭の 1 件を書き、全件を並び順で title に示す
    expect(
      await within(screen.getByRole("table")).findByTitle("POST /login\nGET /search", {
        normalizer: (text) => text,
      }),
    ).toHaveTextContent(/^POST \/login\+1/);
  });

  it("関連Findingの読み込み中は、0件扱いにせず読み込み中を示す", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(findingApi.fetchDomainFindingsApi).mockReturnValue(new Promise(() => {}));

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/1/findings" });

    await screen.findByRole("heading", { name: "Production System" });
    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
    expect(screen.queryByText("Findingはまだありません。")).not.toBeInTheDocument();
  });

  it("関連Findingの取得に失敗したら、0件扱いにせずエラー内容を示す", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(findingApi.fetchDomainFindingsApi).mockRejectedValue(
      new Error("一覧を取得できません"),
    );

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/1/findings" });

    expect(await screen.findByRole("alert")).toHaveTextContent("一覧を取得できません");
    expect(screen.queryByText("Findingはまだありません。")).not.toBeInTheDocument();
  });

  it("概要に基本情報を出し、タブはそれぞれのパスへ移る", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/1" });

    expect(await screen.findByRole("heading", { name: "Production System" })).toBeInTheDocument();
    expect(screen.getByText("https://prod.example.com")).toBeInTheDocument();
    expect(screen.getByText("Important Scope Notes")).toBeInTheDocument();
    expect(screen.getByText("SQL Injection")).toBeInTheDocument();
    expect(screen.getByText("XSS")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ドメイン" })).toHaveAttribute("href", "/domains");
    expect(screen.getByText("2026/09/01 〜 2026/09/10")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "編集" })).toHaveAttribute("href", "/domains/1/edit");
    expect(screen.getByRole("link", { name: "報告書のプレビュー" })).toHaveAttribute(
      "href",
      "/domains/1/report",
    );

    const tabs = screen.getByRole("navigation", { name: "ドメイン詳細のタブ" });
    const tabHrefs = within(tabs)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);
    expect(tabHrefs).toEqual([
      ["概要", "/domains/1"],
      ["Finding", "/domains/1/findings"],
      ["診断項目", "/domains/1/tests"],
      ["認可", "/domains/1/authz"],
      ["アカウント", "/domains/1/credentials"],
      ["エンドポイント", "/domains/1/endpoints"],
      ["遷移フロー", "/domains/1/flows"],
      ["スキャン", "/domains/1/scans"],
      ["更新履歴", "/domains/1/history"],
    ]);
    expect(within(tabs).getByRole("link", { name: "概要" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await screen.findByText("エンドポイントはまだありません。")).toBeInTheDocument();

    fireEvent.click(within(tabs).getByRole("link", { name: "Finding" }));
    expect(await screen.findByText("Findingはまだありません。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Findingを作成" })).toHaveAttribute(
      "href",
      "/domains/1/findings/add",
    );
    expect(within(tabs).getByRole("link", { name: "Finding" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // 見出しと操作はタブを移っても残す
    expect(screen.getByRole("heading", { name: "Production System" })).toBeInTheDocument();
  });

  it("削除済みドメインは削除済みと示し、編集や Finding 作成の導線を出さない", async () => {
    // 削除済みドメインを開けるのは管理者だけ
    loginAs(true);
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
      ...mockDomain,
      deleted: true,
      deletedAt: "2026-09-20T00:00:00.000Z",
    });

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, {
      route: "/domains/1/findings",
    });

    expect(await screen.findByText("このドメインは削除されています")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "編集" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Findingを作成" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "報告書のプレビュー" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "その他の操作" })).not.toBeInTheDocument();
  });

  it("取得に失敗したら、見つからない扱いにせずエラー内容を示す", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockRejectedValue(new Error("サーバーに接続できません"));

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/1" });

    expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに接続できません");
    expect(screen.queryByText("ドメインが見つかりません。")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ドメインに戻る" })).toHaveAttribute(
      "href",
      "/domains",
    );
  });

  it("renders not found state when the domain does not exist", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockRejectedValue(
      new ApiError(
        404,
        { error: "診断対象ドメインが見つかりません" },
        "診断対象ドメインが見つかりません",
      ),
    );

    renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route: "/domains/999" });

    await waitFor(() => {
      expect(screen.getByText("ドメインが見つかりません。")).toBeInTheDocument();
    });

    expect(screen.getByRole("link", { name: "ドメインに戻る" })).toHaveAttribute(
      "href",
      "/domains",
    );
  });
});
