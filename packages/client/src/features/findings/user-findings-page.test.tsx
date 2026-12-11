// @vitest-environment jsdom

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as displaySettingsApi from "../../shared/api/display-settings";
import { buildFindingListItem } from "../../test/fixtures";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as userApi from "../users/api";
import * as findingApi from "./api";
import { UserFindingsPage } from "./pages/user-findings-page";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  deleteFindingApi: vi.fn(),
  fetchUserFindingsApi: vi.fn(),
}));

vi.mock("../users/api", () => ({
  fetchUsersApi: vi.fn(),
  fetchUserOptionsApi: vi.fn().mockResolvedValue([]),
  fetchUserApi: vi.fn(),
  createUserApi: vi.fn(),
  deleteUserApi: vi.fn(),
}));

const mockUser: userApi.User = {
  id: 1,
  username: "alice",
  isAdmin: false,
};

const mockFindings = [buildFindingListItem()];

describe("UserFindingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
  });

  it("renders assigned findings successfully", async () => {
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse(mockFindings));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/findings" element={<UserFindingsPage />} />
      </Routes>,
      { route: "/users/1/findings" },
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "aliceの担当Finding" })).toBeInTheDocument();
    });

    expect(screen.getByRole("link", { name: "Portal App" })).toHaveAttribute("href", "/domains/1");
    expect(screen.getByRole("link", { name: "SQL Injection in Search" })).toHaveAttribute(
      "href",
      "/findings/101",
    );
    const row = screen.getByRole("row", { name: /SQL Injection in Search/ });
    expect(within(row).getByText("緊急")).toBeInTheDocument();
    expect(within(row).getByText("診断中")).toBeInTheDocument();
    for (const header of ["ドメイン", "タイトル", "危険度", "被害度", "実現度", "進捗"]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeInTheDocument();
    }
  });

  it("管理者は担当一覧から Finding を削除できる", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 9, username: "admin", isAdmin: true },
    });
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse(mockFindings));
    vi.mocked(findingApi.deleteFindingApi).mockResolvedValue({ success: true, id: 101 });

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/findings" element={<UserFindingsPage />} />
      </Routes>,
      { route: "/users/1/findings" },
    );

    expect(await screen.findByRole("columnheader", { name: "操作" })).toBeInTheDocument();
    await openMenu("Finding SQL Injection in Search の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm(/SQL Injection in Search/, "confirm");
    await waitFor(() => {
      expect(findingApi.deleteFindingApi).toHaveBeenCalledWith(101);
    });
  });

  it("未検出の Finding は設定の文字をタイトルに付け、危険度も未検出と示す", async () => {
    vi.mocked(displaySettingsApi.fetchDisplaySettingsApi).mockResolvedValue({
      notFoundPrefix: "【未】",
    });
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(
      listResponse([{ ...mockFindings[0], notFound: true }]),
    );

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/findings" element={<UserFindingsPage />} />
      </Routes>,
      { route: "/users/1/findings" },
    );

    const link = await screen.findByRole("link", { name: "【未】 SQL Injection in Search" });
    const row = link.closest("tr") as HTMLElement;
    expect(within(row).getByText("未検出")).toBeInTheDocument();
    expect(within(row).queryByText("緊急")).not.toBeInTheDocument();
  });

  it("renders empty state when no findings are assigned", async () => {
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/findings" element={<UserFindingsPage />} />
      </Routes>,
      { route: "/users/1/findings" },
    );

    await waitFor(() => {
      expect(screen.getByText("担当Findingはまだありません。")).toBeInTheDocument();
    });
  });

  it("隠した担当者の列の検索の条件は、URL に残っていても送らない", async () => {
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse(mockFindings));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/findings" element={<UserFindingsPage />} />
      </Routes>,
      { route: "/users/1/findings?assignee=bob&reviewer=carol&location=x" },
    );

    await screen.findByText("SQL Injection in Search");
    expect(findingApi.fetchUserFindingsApi).toHaveBeenLastCalledWith(
      1,
      "findings",
      expect.objectContaining({ filters: { reviewer: "carol" } }),
    );
  });

  it("ユーザーの取得に失敗したら、見つからない扱いにせずエラー内容を示す", async () => {
    vi.mocked(userApi.fetchUserApi).mockRejectedValue(new Error("サーバーに接続できません"));
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/findings" element={<UserFindingsPage />} />
      </Routes>,
      { route: "/users/1/findings" },
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに接続できません");
    expect(screen.queryByText("ユーザーが見つかりません。")).not.toBeInTheDocument();
  });

  it("担当Findingの取得に失敗したらエラー内容を示す", async () => {
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockRejectedValue(new Error("一覧を取得できません"));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/findings" element={<UserFindingsPage />} />
      </Routes>,
      { route: "/users/1/findings" },
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("一覧を取得できません");
  });
});
