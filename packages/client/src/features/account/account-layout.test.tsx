// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountRoutes } from "../../app-routes";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("../api-tokens/api", () => ({
  fetchApiTokensApi: vi.fn().mockResolvedValue([]),
  createApiTokenApi: vi.fn(),
  deleteApiTokenApi: vi.fn(),
}));

const renderAccount = (route: string) =>
  renderWithProviders(<Routes>{accountRoutes()}</Routes>, { route });

describe("個人設定", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("riskarm_token", "valid-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 7, username: "tester", isAdmin: true },
    });
  });

  it("/account はパスワードのタブへ移し、見出しにユーザー名と権限を表示する", async () => {
    renderAccount("/account");

    // 画面とタブの中身は開いたときに読み込むので、パスワードのタブが出るまで待つ
    expect(await screen.findByLabelText(/現在のパスワード/)).toBeInTheDocument();
    const tabs = await screen.findByRole("navigation", { name: "個人設定のタブ" });
    expect(
      within(tabs)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["パスワード", "/account/password"],
      ["APIトークン", "/account/api-tokens"],
    ]);
    expect(within(tabs).getByRole("link", { name: "パスワード" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("heading", { level: 1, name: "個人設定" })).toBeInTheDocument();
    expect(screen.getByText("tester")).toBeInTheDocument();
    expect(screen.getByText("管理者")).toBeInTheDocument();
  });
});
