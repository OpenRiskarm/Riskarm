// @vitest-environment jsdom

import { screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildFindingListItem } from "../../test/fixtures";
import { listResponse, renderWithProviders } from "../../test/test-utils";
import * as userApi from "../users/api";
import * as findingApi from "./api";
import { UserReviewsPage } from "./pages/user-reviews-page";

vi.mock("../users/api", () => ({
  fetchUsersApi: vi.fn(),
  fetchUserOptionsApi: vi.fn().mockResolvedValue([]),
  fetchUserApi: vi.fn(),
  createUserApi: vi.fn(),
  deleteUserApi: vi.fn(),
}));

vi.mock("./api", () => ({ fetchUserFindingsApi: vi.fn() }));

const mockUser: userApi.User = {
  id: 2,
  username: "bob",
  isAdmin: true,
};

const mockFindings = [
  buildFindingListItem({
    id: 102,
    title: "XSS in Comments",
    status: "COMPLETED",
    severity: "高",
    feasibility: "中",
    riskLevel: "高",
    updatedAt: "2026-09-02T00:00:00.000Z",
  }),
];

describe("UserReviewsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
  });

  it("renders review findings successfully", async () => {
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse(mockFindings));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/reviews" element={<UserReviewsPage />} />
      </Routes>,
      { route: "/users/2/reviews" },
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "bobのレビュー待ち" })).toBeInTheDocument();
    });

    expect(screen.getByText("Portal App")).toBeInTheDocument();
    expect(screen.getByText("XSS in Comments")).toBeInTheDocument();
    expect(findingApi.fetchUserFindingsApi).toHaveBeenCalledWith(2, "reviews", expect.anything());
    // レビュアーと進捗の列はすべて同じ値になるので出さない
    expect(screen.queryByRole("columnheader", { name: "レビュアー" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "進捗" })).not.toBeInTheDocument();
  });

  it("renders empty state when no findings need review", async () => {
    vi.mocked(userApi.fetchUserApi).mockResolvedValue(mockUser);
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/reviews" element={<UserReviewsPage />} />
      </Routes>,
      { route: "/users/2/reviews" },
    );

    await waitFor(() => {
      expect(screen.getByText("レビュー待ちのFindingはありません。")).toBeInTheDocument();
    });
  });

  it("ユーザーの取得に失敗したら、見つからない扱いにせずエラー内容を示す", async () => {
    vi.mocked(userApi.fetchUserApi).mockRejectedValue(new Error("サーバーに接続できません"));
    vi.mocked(findingApi.fetchUserFindingsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(
      <Routes>
        <Route path="/users/:id/reviews" element={<UserReviewsPage />} />
      </Routes>,
      { route: "/users/2/reviews" },
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに接続できません");
    expect(screen.queryByText("ユーザーが見つかりません。")).not.toBeInTheDocument();
  });
});
