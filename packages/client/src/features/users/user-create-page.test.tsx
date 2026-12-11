// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { beforeUnloadPrevented, renderWithProviders } from "../../test/test-utils";
import * as userApi from "./api";
import { UserCreatePage } from "./pages/user-create-page";

vi.mock("./api", () => ({
  fetchUsersApi: vi.fn(),
  fetchUserOptionsApi: vi.fn().mockResolvedValue([]),
  fetchUserApi: vi.fn(),
  createUserApi: vi.fn(),
  deleteUserApi: vi.fn(),
}));

describe("UserCreatePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
  });

  it("renders form fields and accessible back link", () => {
    renderWithProviders(
      <Routes>
        <Route path="/users/create" element={<UserCreatePage />} />
      </Routes>,
      { route: "/users/create" },
    );

    expect(screen.getByRole("heading", { name: "ユーザーの追加" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ユーザー" })).toHaveAttribute("href", "/users");

    expect(screen.getByLabelText("ユーザー名")).toBeInTheDocument();
    expect(screen.getByLabelText("パスワード")).toBeInTheDocument();
    expect(screen.getByLabelText("管理者")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ユーザーを追加" })).toBeInTheDocument();
  });

  it("入力があるときだけ、画面を離れる前に確認する", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/users/create" element={<UserCreatePage />} />
      </Routes>,
      { route: "/users/create" },
    );
    expect(beforeUnloadPrevented()).toBe(false);

    fireEvent.input(screen.getByLabelText("ユーザー名"), { target: { value: "new-user" } });
    await waitFor(() => expect(beforeUnloadPrevented()).toBe(true));
  });

  it("validates empty username and short password before submission", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/users/create" element={<UserCreatePage />} />
      </Routes>,
      { route: "/users/create" },
    );

    fireEvent.click(screen.getByRole("button", { name: "ユーザーを追加" }));

    await waitFor(() => {
      expect(screen.getByText("ユーザー名を入力してください")).toBeInTheDocument();
      expect(screen.getByText("パスワードは8文字以上で入力してください")).toBeInTheDocument();
    });

    expect(userApi.createUserApi).not.toHaveBeenCalled();
  });

  it("submits valid form data to create a user", async () => {
    vi.mocked(userApi.createUserApi).mockResolvedValue({
      id: 3,
      username: "john_doe",
      isAdmin: true,
    });

    renderWithProviders(
      <Routes>
        <Route path="/users/create" element={<UserCreatePage />} />
      </Routes>,
      { route: "/users/create" },
    );

    fireEvent.change(screen.getByLabelText("ユーザー名"), {
      target: { value: "john_doe" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByLabelText("管理者"));

    fireEvent.click(screen.getByRole("button", { name: "ユーザーを追加" }));

    await waitFor(() => {
      expect(userApi.createUserApi).toHaveBeenCalledWith({
        username: "john_doe",
        password: "password123",
        isAdmin: true,
      });
    });
  });

  it("displays conflict error when username already exists", async () => {
    vi.mocked(userApi.createUserApi).mockRejectedValue(
      new ApiError(409, { error: "duplicate" }, "Conflict"),
    );

    renderWithProviders(
      <Routes>
        <Route path="/users/create" element={<UserCreatePage />} />
      </Routes>,
      { route: "/users/create" },
    );

    fireEvent.change(screen.getByLabelText("ユーザー名"), {
      target: { value: "existing_user" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "password123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "ユーザーを追加" }));

    await waitFor(() => {
      expect(screen.getByText("このユーザー名は既に使用されています")).toBeInTheDocument();
    });
  });
});
