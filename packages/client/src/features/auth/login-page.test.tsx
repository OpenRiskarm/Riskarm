// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../../shared/components/toast";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "./api";
import { LoginPage } from "./login-page";

vi.mock("../../shared/components/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("./api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders login form with username and password inputs", () => {
    renderWithProviders(<LoginPage />);

    // サイドバーの外にある画面なので、ページの主見出し (h1) を自分で持つ
    expect(screen.getByRole("heading", { level: 1, name: "ログイン" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByLabelText("ユーザー名")).toBeInTheDocument();
    expect(screen.getByLabelText("パスワード")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ログイン" })).toBeInTheDocument();
  });

  it("calls login API with entered credentials on submit", async () => {
    const mockLogin = vi.mocked(authApi.loginApi).mockResolvedValue({
      token: "mock-jwt-token",
      user: { id: 1, username: "admin", isAdmin: true },
    });

    renderWithProviders(<LoginPage />);

    fireEvent.change(screen.getByLabelText("ユーザー名"), {
      target: { value: "admin" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith({
        username: "admin",
        password: "password123",
      });
    });
  });

  it("displays error message when login fails", async () => {
    vi.mocked(authApi.loginApi).mockRejectedValue(
      new Error("ユーザー名またはパスワードが違います"),
    );

    renderWithProviders(<LoginPage />);

    fireEvent.change(screen.getByLabelText("ユーザー名"), {
      target: { value: "wrong-user" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "wrong-pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("ユーザー名またはパスワードが違います");
    });
    // 画面内の alert とトーストで同じ内容を二重に読み上げない
    expect(toast.error).not.toHaveBeenCalled();
  });
});
