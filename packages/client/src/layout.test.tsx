// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as authApi from "./features/auth/api";
import { Layout } from "./layout";
import { renderWithProviders } from "./test/test-utils";

vi.mock("./features/auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

const renderLayout = (route = "/domains") =>
  renderWithProviders(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/domains" element={<p>content</p>} />
        <Route path="/domains/:id" element={<p>detail</p>} />
        <Route path="/findings/:id" element={<p>finding</p>} />
        <Route path="/users/:id/findings" element={<p>mine</p>} />
        <Route path="/account/password" element={<p>account</p>} />
      </Route>
    </Routes>,
    { route },
  );

// ログイン中のユーザーは確認の応答の後に出る。ユーザーに依らないナビより遅れて出ることを常に再現し、
// 表示を待たずに確かめるテストを負荷の有無に関わらず失敗させる
const loginAs = (isAdmin: boolean) => {
  localStorage.setItem("riskarm_token", "valid-token");
  vi.mocked(authApi.checkAuthApi).mockImplementation(
    () =>
      new Promise((resolve) =>
        setTimeout(() => resolve({ user: { id: 7, username: "tester", isAdmin } }), 50),
      ),
  );
};

describe("Layout サイドバー", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it("ナビをグループに分けて表示し、現在のページを示す", async () => {
    loginAs(true);
    renderLayout();

    await screen.findByRole("list", { name: "自分の作業" });
    expect(screen.getByRole("link", { name: "ドメイン" })).toHaveAttribute("aria-current", "page");
    const groupLinks = (name: string) =>
      within(screen.getByRole("list", { name }))
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]);
    expect(groupLinks("自分の作業")).toEqual([
      ["担当Finding", "/users/7/findings"],
      ["担当診断項目", "/users/7/test-items"],
      ["レビュー待ち", "/users/7/reviews"],
    ]);
    expect(groupLinks("診断")).toEqual([
      ["ドメイン", "/domains"],
      ["Finding", "/findings"],
    ]);
    expect(groupLinks("ライブラリ")).toEqual([
      ["テンプレート", "/templates"],
      ["診断観点", "/perspectives"],
    ]);
    expect(groupLinks("管理")).toEqual([
      ["ユーザー", "/users"],
      ["属性", "/attributes"],
      ["システム設定", "/settings"],
      ["削除済みアイテム", "/admin/deleted-items"],
    ]);
    expect(screen.queryByRole("link", { name: "パスワード変更" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "APIトークン" })).not.toBeInTheDocument();
  });

  it("配下のページでも、そのナビを現在地として示す", async () => {
    loginAs(true);
    renderLayout("/domains/5");

    expect(await screen.findByRole("link", { name: "ドメイン" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("Finding の詳細ではドメインを現在地にする", async () => {
    loginAs(true);
    renderLayout("/findings/12");

    expect(await screen.findByRole("link", { name: "ドメイン" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Finding" })).not.toHaveAttribute("aria-current");
  });

  it("担当Findingを開いてもユーザーは現在地にしない", async () => {
    loginAs(true);
    renderLayout("/users/7/findings");

    expect(await screen.findByRole("link", { name: "担当Finding" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "ユーザー" })).not.toHaveAttribute("aria-current");
  });

  it("管理者でなければ管理用ナビを表示しない", async () => {
    loginAs(false);
    renderLayout();

    await screen.findByRole("link", { name: "担当Finding" });
    expect(screen.queryByRole("list", { name: "管理" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "ユーザー" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "システム設定" })).not.toBeInTheDocument();
  });

  it("ユーザー名から個人設定へ移れ、その配下では現在地として示す", async () => {
    loginAs(true);
    renderLayout("/account/password");

    const account = await screen.findByRole("link", { name: /tester/ });
    expect(account).toHaveAttribute("href", "/account");
    expect(account).toHaveAttribute("aria-current", "page");
    expect(within(account).getByText("管理者")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ドメイン" })).not.toHaveAttribute("aria-current");
  });

  // ログイン画面へ移すのは ProtectedRoute（app.test.tsx で確かめる）
  it("ログアウトするとログアウトの要求を送り、トークンを消す", async () => {
    vi.mocked(authApi.logoutApi).mockResolvedValue(undefined);
    loginAs(false);
    renderLayout();

    fireEvent.click(await screen.findByRole("button", { name: "ログアウト" }));

    await waitFor(() => expect(localStorage.getItem("riskarm_token")).toBeNull());
    expect(authApi.logoutApi).toHaveBeenCalled();
  });

  it("折りたたみ状態を localStorage に保存し、閉じてもリンク名を失わない", async () => {
    loginAs(false);
    renderLayout();
    await screen.findByText("tester");

    fireEvent.click(screen.getByRole("button", { name: "サイドバーを閉じる" }));

    expect(localStorage.getItem("isSidebarOpen")).toBe("false");
    expect(screen.queryByText("ドメイン")).not.toBeInTheDocument();
    const domains = screen.getByRole("link", { name: "ドメイン" });
    expect(domains).not.toHaveAttribute("title");
    expect(screen.getByRole("list", { name: "診断" })).toBeInTheDocument();
    // 閉じた状態ではアバターだけを出し、名前は aria-label で示す
    expect(screen.queryByText("tester")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "tester" })).toHaveAttribute("href", "/account");
    expect(screen.getByRole("button", { name: "サイドバーを開く" })).toBeInTheDocument();

    // フォーカスで名前のツールチップを出しても、名前と同じ文を説明として重ねて読ませない
    act(() => domains.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent("ドメイン");
    expect(domains).not.toHaveAttribute("aria-describedby");
  });

  it("サイドバーを閉じていてもテーマを切り替えられる", async () => {
    localStorage.setItem("isSidebarOpen", "false");
    document.documentElement.dataset.theme = "dark";
    loginAs(false);
    renderLayout();

    fireEvent.click(await screen.findByRole("button", { name: "ライトモードに切り替え" }));

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.getByRole("button", { name: "ダークモードに切り替え" })).toBeInTheDocument();
  });

  it("保存された折りたたみ状態で開始する", async () => {
    localStorage.setItem("isSidebarOpen", "false");
    loginAs(false);
    renderLayout();

    expect(await screen.findByRole("button", { name: "サイドバーを開く" })).toBeInTheDocument();
  });
});

describe("Layout 読み込み中", () => {
  it("ナビとユーザー欄をスケルトンにして操作を止め、子のルートを描かない", () => {
    renderWithProviders(
      <Routes>
        <Route path="/domains" element={<Layout loading />} />
      </Routes>,
      { route: "/domains" },
    );

    expect(screen.getByRole("navigation", { name: "メイン" })).toHaveAttribute("aria-busy", "true");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "ログアウト" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("button", { name: /に切り替え$/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
  });
});
