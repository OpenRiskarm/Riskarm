// @vitest-environment jsdom
import type { ApiTokenResponse } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beforeUnloadPrevented, openMenu, renderWithProviders } from "../../test/test-utils";
import { ApiTokensPage } from "./pages/api-tokens-page";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const TOKEN = "rk_secretsecretsecretsecretsecretsecretsecret";

describe("ApiTokensPage", () => {
  let stored: ApiTokenResponse[];

  beforeEach(() => {
    stored = [];
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/auth/check") return json({ id: 1, username: "alice", isAdmin: false });
        if (init?.method === "DELETE") {
          stored = [];
          return json({ success: true, id: 1 });
        }
        if (path === "/api/api-tokens" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          const row = {
            id: 1,
            name: body.name,
            admin: false,
            readOnly: body.readOnly,
            createdAt: "2026-10-01T00:00:00.000Z",
            expiresAt: "2026-12-30T00:00:00.000Z",
          };
          stored = [row];
          return json({ ...row, token: TOKEN }, 201);
        }
        return json(stored);
      }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it("表示中のトークンを削除すると、平文の表示も閉じる", async () => {
    renderWithProviders(<ApiTokensPage />);
    fireEvent.input(await screen.findByRole("textbox", { name: /^名前/ }), {
      target: { value: "CLI" },
    });
    fireEvent.click(screen.getByRole("button", { name: "トークンを作成" }));
    expect(await screen.findByDisplayValue(TOKEN)).toBeInTheDocument();

    await openMenu("APIトークン「CLI」の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "削除" }),
    );
    await waitFor(() => expect(screen.queryByDisplayValue(TOKEN)).not.toBeInTheDocument());
  });

  it("作成したトークンを表示している間だけ、画面を離れる前に確認する", async () => {
    renderWithProviders(<ApiTokensPage />);
    fireEvent.input(await screen.findByRole("textbox", { name: /^名前/ }), {
      target: { value: "CLI" },
    });
    expect(beforeUnloadPrevented()).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "トークンを作成" }));
    await screen.findByDisplayValue(TOKEN);
    expect(beforeUnloadPrevented()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByDisplayValue(TOKEN)).not.toBeInTheDocument());
    expect(beforeUnloadPrevented()).toBe(false);
  });

  it("作成した直後だけトークンを表示し、開き直すと表示しない", async () => {
    const { unmount } = renderWithProviders(<ApiTokensPage />);
    fireEvent.input(await screen.findByRole("textbox", { name: /^名前/ }), {
      target: { value: "CLI" },
    });
    fireEvent.click(screen.getByRole("button", { name: "トークンを作成" }));

    expect(await screen.findByDisplayValue(TOKEN)).toBeInTheDocument();
    expect(await screen.findByRole("cell", { name: "CLI" })).toBeInTheDocument();
    const [, init] = vi.mocked(fetch).mock.calls.find(([, i]) => i?.method === "POST") ?? [];
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "CLI",
      expiresInDays: 90,
      readOnly: false,
      admin: false,
    });
    // 管理者でなければ、管理者の権限を付ける欄を出さない
    expect(screen.queryByLabelText("管理者の権限を付ける")).not.toBeInTheDocument();

    unmount();
    renderWithProviders(<ApiTokensPage />);
    expect(await screen.findByRole("cell", { name: "CLI" })).toBeInTheDocument();
    expect(screen.queryByDisplayValue(TOKEN)).not.toBeInTheDocument();
  });

  it("読み取り専用を選んで作成でき、一覧の行にバッジを表示する", async () => {
    renderWithProviders(<ApiTokensPage />);
    fireEvent.input(await screen.findByRole("textbox", { name: /^名前/ }), {
      target: { value: "ro" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /読み取り専用/ }));
    fireEvent.click(screen.getByRole("button", { name: "トークンを作成" }));

    const row = (await screen.findByRole("cell", { name: /ro/ })).closest("tr") as HTMLElement;
    expect(within(row).getByText(/読み取り専用/)).toBeInTheDocument();
    const [, init] = vi.mocked(fetch).mock.calls.find(([, i]) => i?.method === "POST") ?? [];
    expect(JSON.parse(String(init?.body))).toMatchObject({ name: "ro", readOnly: true });
  });
});

describe("管理者の ApiTokensPage", () => {
  beforeEach(() => {
    localStorage.setItem("riskarm_token", "dummy-token");
    let tokens: ApiTokenResponse[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/auth/check") return json({ id: 1, username: "admin", isAdmin: true });
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          const row = {
            id: 1,
            name: body.name,
            admin: body.admin,
            readOnly: body.readOnly,
            createdAt: "2026-10-01T00:00:00.000Z",
            expiresAt: "2026-12-30T00:00:00.000Z",
          };
          tokens = [row];
          return json({ ...row, token: TOKEN }, 201);
        }
        return json(tokens);
      }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it("管理者の権限を付けて作成でき、一覧に管理者のバッジを表示する", async () => {
    renderWithProviders(<ApiTokensPage />);
    fireEvent.input(await screen.findByRole("textbox", { name: /^名前/ }), {
      target: { value: "sync" },
    });
    fireEvent.click(await screen.findByLabelText("管理者の権限を付ける"));
    fireEvent.click(screen.getByRole("button", { name: "トークンを作成" }));

    const row = (await screen.findByRole("cell", { name: /sync/ })).closest("tr") as HTMLElement;
    expect(within(row).getByText("管理者")).toBeInTheDocument();
    const [, init] = vi.mocked(fetch).mock.calls.find(([, i]) => i?.method === "POST") ?? [];
    expect(JSON.parse(String(init?.body))).toMatchObject({ name: "sync", admin: true });
  });
});

describe("ApiTokensPage の削除", () => {
  beforeEach(() => {
    localStorage.setItem("riskarm_token", "dummy-token");
    let tokens = [1, 2].map((id) => ({
      id,
      name: `token-${id}`,
      admin: false,
      readOnly: false,
      createdAt: "2026-10-01T00:00:00.000Z",
      expiresAt: "2026-12-30T00:00:00.000Z",
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/auth/check") return json({ id: 1, username: "alice", isAdmin: false });
        if (init?.method === "DELETE") {
          const id = Number(path.split("/").pop());
          tokens = tokens.filter((token) => token.id !== id);
          return json({ success: true, id });
        }
        return json(tokens);
      }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  async function deleteToken(name: string) {
    await openMenu(`APIトークン「${name}」の操作`);
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "削除" }),
    );
  }

  it("削除した行の位置の操作のボタンへ、行が無くなれば一覧の見出しへフォーカスを移す", async () => {
    renderWithProviders(<ApiTokensPage />);

    await deleteToken("token-1");
    const next = screen.getByRole("button", { name: "APIトークン「token-2」の操作" });
    await waitFor(() => expect(next).toHaveFocus());

    await deleteToken("token-2");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "作成済みのトークン", level: 2 })).toHaveFocus(),
    );
  });
});

describe("ApiTokensPage の名前の検索", () => {
  beforeEach(() => {
    localStorage.setItem("riskarm_token", "dummy-token");
    localStorage.setItem("riskarm:pageSize", "25");
    const tokens = Array.from({ length: 30 }, (_, index) => ({
      id: index + 1,
      name: index === 0 ? "CLI" : `token-${index + 1}`,
      admin: false,
      readOnly: false,
      createdAt: "2026-10-01T00:00:00.000Z",
      expiresAt: "2026-12-30T00:00:00.000Z",
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        path === "/api/auth/check"
          ? json({ id: 1, username: "alice", isAdmin: false })
          : json(tokens),
      ),
    );
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  const rowNames = () =>
    within(screen.getByRole("table", { name: "作成済みのトークン" }))
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[0]?.textContent);

  it("URL の name に部分一致する名前のトークンだけを出す", async () => {
    renderWithProviders(<ApiTokensPage />, { route: "/account/api-tokens?name=cli" });

    await waitFor(() => expect(rowNames()).toEqual(["CLI"]));
    expect(screen.getByRole("searchbox", { name: "名前で検索" })).toHaveValue("cli");
  });

  it("検索を変えると 1 ページ目に戻る", async () => {
    renderWithProviders(<ApiTokensPage />, { route: "/account/api-tokens" });
    await waitFor(() => expect(rowNames()).toHaveLength(25));
    fireEvent.click(screen.getByRole("button", { name: "次のページ" }));
    await waitFor(() => expect(rowNames()).toHaveLength(5));

    fireEvent.change(screen.getByRole("searchbox", { name: "名前で検索" }), {
      target: { value: "token" },
    });
    await waitFor(() => expect(rowNames()).toHaveLength(25));
    expect(rowNames()[0]).toBe("token-2");
    expect(new URLSearchParams(window.location.search).get("name")).toBe("token");
  });
});

describe("ApiTokensPage の 2 ページ目の削除と取得の失敗", () => {
  let failList: boolean;

  beforeEach(() => {
    failList = false;
    localStorage.setItem("riskarm_token", "dummy-token");
    localStorage.setItem("riskarm:pageSize", "25");
    let tokens = Array.from({ length: 26 }, (_, index) => ({
      id: index + 1,
      name: `token-${index + 1}`,
      admin: false,
      readOnly: false,
      createdAt: "2026-10-01T00:00:00.000Z",
      expiresAt: "2026-12-30T00:00:00.000Z",
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/auth/check") return json({ id: 1, username: "alice", isAdmin: false });
        if (init?.method === "DELETE") {
          const id = Number(path.split("/").pop());
          tokens = tokens.filter((token) => token.id !== id);
          return json({ success: true, id });
        }
        return failList ? json({ error: "失敗" }, 500) : json(tokens);
      }),
    );
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  async function deleteToken(name: string) {
    await openMenu(`APIトークン「${name}」の操作`);
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "削除" }),
    );
  }

  it("ページの最後の 1 行を削除したら、前のページの最後の行の操作のボタンへフォーカスを移す", async () => {
    renderWithProviders(<ApiTokensPage />);
    await screen.findByRole("cell", { name: "token-1" });
    fireEvent.click(screen.getByRole("button", { name: "次のページ" }));

    await deleteToken("token-26");
    const previous = await screen.findByRole("button", { name: "APIトークン「token-25」の操作" });
    await waitFor(() => expect(previous).toHaveFocus());
  });

  it("取り直しに失敗しても取得済みの一覧を残し、失敗を一覧の上に示す", async () => {
    renderWithProviders(<ApiTokensPage />);
    await screen.findByRole("cell", { name: "token-1" });

    failList = true;
    await deleteToken("token-2");
    expect(await screen.findByRole("alert")).toHaveTextContent("APIトークンを取得できませんでした");
    expect(screen.getByRole("cell", { name: "token-1" })).toBeInTheDocument();
  });
});
