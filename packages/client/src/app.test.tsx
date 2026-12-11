// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app";
import * as authApi from "./features/auth/api";
import * as domainApi from "./features/domains/api";
import * as findingApi from "./features/findings/api";
import * as settingsApi from "./features/settings/api";
import * as templateApi from "./features/templates/api";
import { ApiError, NetworkError } from "./shared/api/client";
import { buildSetting } from "./test/fixtures";
import { listResponse, renderWithProviders } from "./test/test-utils";

vi.mock("./features/auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./features/domains/api", () => ({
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

vi.mock("./features/findings/api", () => ({
  fetchFindingsApi: vi.fn(),
  fetchDomainFindingsApi: vi.fn(),
  fetchFindingApi: vi.fn(),
  createFindingApi: vi.fn(),
  updateFindingApi: vi.fn(),
  deleteFindingApi: vi.fn(),
  restoreFindingApi: vi.fn(),
}));

vi.mock("./features/templates/api", () => ({
  fetchTemplatesApi: vi.fn(),
  fetchTemplateOptionsApi: vi.fn().mockResolvedValue([]),
  fetchTemplateCategoriesApi: vi.fn().mockResolvedValue([]),
  fetchTemplateApi: vi.fn(),
  createTemplateApi: vi.fn(),
  updateTemplateApi: vi.fn(),
  deleteTemplateApi: vi.fn(),
  bulkDeleteTemplatesApi: vi.fn(),
  bulkRestoreTemplatesApi: vi.fn(),
}));

vi.mock("./features/settings/api", () => ({
  fetchSettingsApi: vi.fn(),
  updateSettingsApi: vi.fn(),
}));

describe("App Routing and Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("redirects unauthenticated user from /domains to /login", async () => {
    renderWithProviders(<App />, { route: "/domains" });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "ログイン" })).toBeInTheDocument();
    });
  });

  it("allows authenticated user to access /domains", async () => {
    localStorage.setItem("riskarm_token", "valid-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "tester", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<App />, { route: "/domains" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "ドメイン" })).toBeInTheDocument();
    });
  });

  it("redirects unauthenticated user from /admin/deleted-items to /login", async () => {
    renderWithProviders(<App />, { route: "/admin/deleted-items" });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "ログイン" })).toBeInTheDocument();
    });
  });

  it("redirects non-admin user from /admin/deleted-items to /domains", async () => {
    localStorage.setItem("riskarm_token", "valid-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "regular-user", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<App />, { route: "/admin/deleted-items" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "ドメイン" })).toBeInTheDocument();
    });
  });

  it("allows admin user to access /admin/deleted-items", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<App />, { route: "/admin/deleted-items" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "削除済みアイテム" })).toBeInTheDocument();
    });
  });

  it("redirects unauthenticated user from /templates to /login", async () => {
    renderWithProviders(<App />, { route: "/templates" });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "ログイン" })).toBeInTheDocument();
    });
  });

  it("allows general authenticated member to access /templates", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplatesApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<App />, { route: "/templates" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "テンプレート", level: 1 })).toBeInTheDocument();
    });
  });

  it("redirects unauthenticated user from /settings to /login", async () => {
    renderWithProviders(<App />, { route: "/settings" });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "ログイン" })).toBeInTheDocument();
    });
  });

  it("redirects non-admin member from /settings to /domains", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<App />, { route: "/settings" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "ドメイン" })).toBeInTheDocument();
    });
  });

  it("allows admin user to access /settings", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(
      buildSetting({ reportTitle: "タイトル" }),
    );

    renderWithProviders(<App />, { route: "/settings" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "システム設定" })).toBeInTheDocument();
    });
  });

  it("displays Settings link in sidebar navigation for admin users", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<App />, { route: "/domains" });

    await waitFor(() => {
      const settingsLink = screen.getByRole("link", { name: "システム設定" });
      expect(settingsLink).toBeInTheDocument();
      expect(settingsLink).toHaveAttribute("href", "/settings");
    });
  });

  it("does not display Settings link in sidebar navigation for non-admin members", async () => {
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "member", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<App />, { route: "/domains" });

    // ナビが描画されるのを待ってから、管理用リンクが無いことを確かめる
    await screen.findByRole("link", { name: "担当Finding" });
    expect(screen.queryByRole("link", { name: "システム設定" })).not.toBeInTheDocument();
  });

  describe("ログインと画面の行き先", () => {
    const member = { id: 1, username: "member", isAdmin: false };

    const signIn = async () => {
      vi.mocked(authApi.loginApi).mockResolvedValue({ token: "new-token", user: member });
      fireEvent.change(await screen.findByLabelText("ユーザー名"), {
        target: { value: "member" },
      });
      fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "password" } });
      fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    };

    beforeEach(() => {
      vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));
      vi.mocked(templateApi.fetchTemplatesApi).mockResolvedValue(listResponse([]));
    });

    it("ログイン中の存在しない URL は Layout の中に 404 を示す", async () => {
      localStorage.setItem("riskarm_token", "member-token");
      vi.mocked(authApi.checkAuthApi).mockResolvedValue({ user: member });

      renderWithProviders(<App />, { route: "/no-such-page" });

      expect(await screen.findByText("ページが見つかりません。")).toBeInTheDocument();
      expect(screen.getByRole("navigation", { name: "メイン" })).toBeInTheDocument();
      expect(window.location.pathname).toBe("/no-such-page");
    });

    it("未ログインで存在しない URL を開くと、ログインの後に 404 を示す", async () => {
      renderWithProviders(<App />, { route: "/no-such-page" });

      await signIn();

      expect(await screen.findByText("ページが見つかりません。")).toBeInTheDocument();
      expect(window.location.pathname).toBe("/no-such-page");
    });

    it("セッションが切れたら、ログインの後に元の画面へ履歴を増やさずに戻る", async () => {
      localStorage.setItem("riskarm_token", "member-token");
      vi.mocked(authApi.checkAuthApi).mockResolvedValue({ user: member });
      renderWithProviders(<App />, { route: "/templates?q=xss" });
      await screen.findByRole("heading", { name: "テンプレート", level: 1 });
      const historyLength = window.history.length;

      act(() => {
        window.dispatchEvent(new CustomEvent("riskarm:unauthorized"));
      });
      await signIn();

      expect(
        await screen.findByRole("heading", { name: "テンプレート", level: 1 }),
      ).toBeInTheDocument();
      expect(`${window.location.pathname}${window.location.search}`).toBe("/templates?q=xss");
      expect(window.history.length).toBe(historyLength);
    });

    it("ログアウトした後のログインではドメインの一覧へ移る", async () => {
      localStorage.setItem("riskarm_token", "member-token");
      vi.mocked(authApi.checkAuthApi).mockResolvedValue({ user: member });
      vi.mocked(authApi.logoutApi).mockResolvedValue(undefined);
      renderWithProviders(<App />, { route: "/templates" });
      await screen.findByRole("heading", { name: "テンプレート", level: 1 });
      // ログイン後の既定の行き先（ドメインの一覧）と区別できるよう、ログアウトする画面の 1 つ前の履歴をテンプレートにする
      act(() => screen.getByRole("link", { name: "ドメイン" }).click());
      await screen.findByRole("heading", { name: "ドメイン", level: 1 });
      const historyLength = window.history.length;

      fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
      await screen.findByRole("button", { name: "ログイン" });
      // ログイン画面は今の画面の履歴を置き換えて開き、履歴を増やさない
      expect(window.history.length).toBe(historyLength);
      // ログアウトの後に戻る操作で保護された画面へ移っても、元の画面へは戻さない
      await act(async () => {
        const popped = new Promise((resolve) =>
          window.addEventListener("popstate", resolve, { once: true }),
        );
        window.history.back();
        await popped;
      });
      await waitFor(() => expect(window.location.pathname).toBe("/login"));
      await signIn();

      expect(
        await screen.findByRole("heading", { name: "ドメイン", level: 1 }),
      ).toBeInTheDocument();
      expect(window.location.pathname).toBe("/domains");
    });

    it("ログアウトの要求が 401 で未認証イベントが届いても、ログインの後に元の画面へ戻さない", async () => {
      localStorage.setItem("riskarm_token", "member-token");
      vi.mocked(authApi.checkAuthApi).mockResolvedValue({ user: member });
      vi.mocked(authApi.logoutApi).mockImplementation(async () => {
        window.dispatchEvent(new CustomEvent("riskarm:unauthorized"));
        // 応答の本文を読む間に描画が入る
        await new Promise((resolve) => setTimeout(resolve, 0));
        throw new ApiError(401, null, "期限切れ");
      });
      renderWithProviders(<App />, { route: "/templates" });
      await screen.findByRole("heading", { name: "テンプレート", level: 1 });

      fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
      await screen.findByRole("button", { name: "ログイン" });
      await signIn();

      expect(
        await screen.findByRole("heading", { name: "ドメイン", level: 1 }),
      ).toBeInTheDocument();
      expect(window.location.pathname).toBe("/domains");
    });

    it("起動時のログインの確認が 401 以外で失敗したら、トークンを残して再試行できる", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      localStorage.setItem("riskarm_token", "member-token");
      vi.mocked(authApi.checkAuthApi).mockRejectedValueOnce(new NetworkError(new TypeError()));
      renderWithProviders(<App />, { route: "/templates" });

      expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに接続できません");
      expect(localStorage.getItem("riskarm_token")).toBe("member-token");
      expect(window.location.pathname).toBe("/templates");

      vi.mocked(authApi.checkAuthApi).mockResolvedValueOnce({ user: member });
      fireEvent.click(screen.getByRole("button", { name: "再試行" }));

      expect(
        await screen.findByRole("heading", { name: "テンプレート", level: 1 }),
      ).toBeInTheDocument();
      expect(authApi.checkAuthApi).toHaveBeenCalledTimes(2);
      expect(consoleError).toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it("起動時のログインの確認の結果がログインの後に届いたら、その結果を使わない", async () => {
      localStorage.setItem("riskarm_token", "old-token");
      let failCheck: (error: unknown) => void = () => {};
      vi.mocked(authApi.checkAuthApi).mockReturnValueOnce(
        new Promise((_, reject) => {
          failCheck = reject;
        }),
      );
      renderWithProviders(<App />, { route: "/login" });

      await signIn();
      await screen.findByRole("heading", { name: "ドメイン", level: 1 });
      await act(async () => failCheck(new NetworkError(new TypeError())));

      expect(screen.getByRole("heading", { name: "ドメイン", level: 1 })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("起動時のログインの確認が 401 ならトークンを消してログイン画面へ移る", async () => {
      localStorage.setItem("riskarm_token", "expired-token");
      vi.mocked(authApi.checkAuthApi).mockRejectedValueOnce(new ApiError(401, null, "期限切れ"));
      renderWithProviders(<App />, { route: "/templates" });

      expect(await screen.findByRole("button", { name: "ログイン" })).toBeInTheDocument();
      expect(window.location.pathname).toBe("/login");
      expect(localStorage.getItem("riskarm_token")).toBeNull();
    });
  });
});
