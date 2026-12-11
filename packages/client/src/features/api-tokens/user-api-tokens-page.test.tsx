// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { UserApiTokensPage } from "./pages/user-api-tokens-page";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const TOKEN = "rk_secretsecretsecretsecretsecretsecretsecret";

describe("UserApiTokensPage", () => {
  beforeEach(() => {
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/auth/check") {
          return json({ id: 1, username: "admin", isAdmin: true });
        }
        if (path === "/api/users/2") return json({ id: 2, username: "bob", isAdmin: false });
        if (path === "/api/users/2/api-tokens" && init?.method === "POST") {
          return json(
            {
              id: 5,
              name: "CLI",
              admin: false,
              readOnly: true,
              createdAt: "2026-10-01T00:00:00.000Z",
              expiresAt: "2026-12-30T00:00:00.000Z",
              token: TOKEN,
            },
            201,
          );
        }
        if (path === "/api/users/2/api-tokens") return json([]);
        return json({ error: `想定していない要求: ${path}` }, 500);
      }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it("対象のユーザーのトークンを作成し、ユーザーに渡すよう示す", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/users/:id/api-tokens" element={<UserApiTokensPage />} />
      </Routes>,
      { route: "/users/2/api-tokens" },
    );

    expect(
      await screen.findByRole("heading", { name: "bobのAPIトークン", level: 1 }),
    ).toBeVisible();

    fireEvent.input(await screen.findByRole("textbox", { name: /^名前/ }), {
      target: { value: "CLI" },
    });
    // 管理者の権限は本人だけが付けられるので、他のユーザーのトークンには欄を出さない
    expect(screen.queryByLabelText("管理者の権限を付ける")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "トークンを作成" }));

    expect(await screen.findByDisplayValue(TOKEN)).toBeInTheDocument();
    expect(
      screen.getByText("このトークンは再表示できません。ユーザーに渡してから閉じてください。"),
    ).toBeInTheDocument();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "/api/users/2/api-tokens",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
