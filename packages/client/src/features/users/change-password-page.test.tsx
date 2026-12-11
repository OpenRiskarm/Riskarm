// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { ChangePasswordPage } from "./pages/change-password-page";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("ChangePasswordPage", () => {
  beforeEach(() => {
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        path === "/api/auth/check"
          ? json({ id: 1, username: "alice", isAdmin: false })
          : json({ error: "現在のパスワードが正しくありません" }, 403),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("現在のパスワードの誤りは入力欄に示し、ログアウトさせない", async () => {
    renderWithProviders(<ChangePasswordPage />);
    fireEvent.input(await screen.findByLabelText(/現在のパスワード/), {
      target: { value: "wrong" },
    });
    fireEvent.input(screen.getByLabelText(/^新しいパスワード\s*\*?$/), {
      target: { value: "newPassword123" },
    });
    fireEvent.input(screen.getByLabelText(/新しいパスワード（確認）/), {
      target: { value: "newPassword123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "パスワードを変更" }));

    expect(await screen.findByText("現在のパスワードが正しくありません")).toBeInTheDocument();
    expect(localStorage.getItem("riskarm_token")).toBe("dummy-token");
  });

  it("変更すると入力を消して変更した時刻を示し、入力を始めると未保存と示す", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 0, 1, 10, 30));
    vi.mocked(fetch).mockImplementation(async (path) =>
      path === "/api/auth/check" ? json({ id: 1, username: "alice", isAdmin: false }) : json({}),
    );
    renderWithProviders(<ChangePasswordPage />);
    const current = await screen.findByLabelText(/現在のパスワード/);
    fireEvent.input(current, { target: { value: "oldPassword123" } });
    fireEvent.input(screen.getByLabelText(/^新しいパスワード\s*\*?$/), {
      target: { value: "newPassword123" },
    });
    fireEvent.input(screen.getByLabelText(/新しいパスワード（確認）/), {
      target: { value: "newPassword123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "パスワードを変更" }));

    expect(await screen.findByText("保存しました 10:30")).toHaveAttribute("role", "status");
    expect(current).toHaveValue("");
    fireEvent.input(current, { target: { value: "x" } });
    expect(await screen.findByText("未保存の変更があります")).toBeInTheDocument();
  });
});
