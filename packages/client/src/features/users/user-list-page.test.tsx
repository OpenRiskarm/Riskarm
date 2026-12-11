// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as userApi from "./api";
import { UserListPage } from "./pages/user-list-page";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  fetchUsersApi: vi.fn(),
  fetchUserOptionsApi: vi.fn().mockResolvedValue([]),
  fetchUserApi: vi.fn(),
  createUserApi: vi.fn(),
  deleteUserApi: vi.fn(),
  updateUserRoleApi: vi.fn(),
}));

const mockUsers: userApi.User[] = [
  { id: 1, username: "admin", isAdmin: true },
  { id: 2, username: "member", isAdmin: false },
];

describe("UserListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
  });

  it("名前を担当Findingへのリンクにし、管理者にはバッジを付け、操作は行末のメニューに入れる", async () => {
    vi.mocked(userApi.fetchUsersApi).mockResolvedValue(listResponse(mockUsers));

    renderWithProviders(<UserListPage />);

    const member = await screen.findByRole("link", { name: "member" });
    expect(member).toHaveAttribute("href", "/users/2/findings");
    expect(screen.getByRole("heading", { name: "ユーザー" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ユーザーを追加" })).toHaveAttribute(
      "href",
      "/users/create",
    );
    for (const header of ["ユーザー名", "管理者", "操作"]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeInTheDocument();
    }
    const rows = screen.getAllByRole("row");
    const adminRow = rows.find((row) => within(row).queryByRole("link", { name: "admin" }));
    const memberRow = rows.find((row) => within(row).queryByRole("link", { name: "member" }));
    expect(within(adminRow as HTMLElement).getByText("管理者")).toBeInTheDocument();
    expect(within(adminRow as HTMLElement).getByText("(自分)")).toBeInTheDocument();
    expect(within(memberRow as HTMLElement).queryByText("管理者")).not.toBeInTheDocument();
    expect(screen.queryByText("Yes")).not.toBeInTheDocument();

    // 自分は削除できないので、メニューに削除を出さない
    await openMenu("ユーザー admin の操作");
    expect(await screen.findByRole("menuitem", { name: "担当診断項目" })).toHaveAttribute(
      "href",
      "/users/1/test-items",
    );
    expect(screen.getByRole("menuitem", { name: "レビュー待ち" })).toHaveAttribute(
      "href",
      "/users/1/reviews",
    );
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
    // 自分の権限は変更できないので出さず、自分のトークンは個人設定の画面で扱う
    expect(screen.queryByRole("menuitem", { name: /管理者/ })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "APIトークン" })).toHaveAttribute(
      "href",
      "/account/api-tokens",
    );
  });

  it("他のユーザーの行から、確認のうえ管理者にでき、トークンの画面へ移れる", async () => {
    vi.mocked(userApi.fetchUsersApi).mockResolvedValue(listResponse(mockUsers));
    vi.mocked(userApi.updateUserRoleApi).mockResolvedValue({
      id: 2,
      username: "member",
      isAdmin: true,
    });

    renderWithProviders(<UserListPage />);
    await screen.findByRole("link", { name: "member" });

    await openMenu("ユーザー member の操作");
    expect(await screen.findByRole("menuitem", { name: "APIトークン" })).toHaveAttribute(
      "href",
      "/users/2/api-tokens",
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "管理者にする" }));
    await answerConfirm("ユーザー「member」を管理者にしてもよろしいですか？", "confirm");

    await waitFor(() => {
      expect(userApi.updateUserRoleApi).toHaveBeenCalledWith(2, { isAdmin: true });
    });
  });

  it("renders empty state when no users are returned", async () => {
    vi.mocked(userApi.fetchUsersApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<UserListPage />);

    await waitFor(() => {
      expect(screen.getByText("ユーザーはまだいません。")).toBeInTheDocument();
    });
  });

  it("handles user deletion when confirmed", async () => {
    vi.mocked(userApi.fetchUsersApi).mockResolvedValue(listResponse(mockUsers));
    vi.mocked(userApi.deleteUserApi).mockResolvedValue({ success: true, id: 2 });

    renderWithProviders(<UserListPage />);

    await waitFor(() => {
      expect(screen.getByText("member")).toBeInTheDocument();
    });

    await openMenu("ユーザー member の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm("ユーザー「member」を削除してもよろしいですか？", "confirm", "member");
    await waitFor(() => {
      expect(userApi.deleteUserApi).toHaveBeenCalledWith(2);
    });
  });

  it("does not delete user when confirmation is canceled", async () => {
    vi.mocked(userApi.fetchUsersApi).mockResolvedValue(listResponse(mockUsers));

    renderWithProviders(<UserListPage />);

    await waitFor(() => {
      expect(screen.getByText("member")).toBeInTheDocument();
    });

    await openMenu("ユーザー member の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm(/member/, "cancel");
    expect(userApi.deleteUserApi).not.toHaveBeenCalled();
  });

  it("管理者の行は確認のうえ管理者から外し、キャンセルでは変更しない", async () => {
    const users = [...mockUsers, { id: 3, username: "admin2", isAdmin: true }];
    vi.mocked(userApi.fetchUsersApi).mockResolvedValue(listResponse(users));
    vi.mocked(userApi.updateUserRoleApi).mockResolvedValue({
      id: 3,
      username: "admin2",
      isAdmin: false,
    });

    renderWithProviders(<UserListPage />);
    await screen.findByRole("link", { name: "admin2" });

    await openMenu("ユーザー admin2 の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "管理者から外す" }));
    await answerConfirm("ユーザー「admin2」を管理者から外してもよろしいですか？", "cancel");
    expect(userApi.updateUserRoleApi).not.toHaveBeenCalled();

    await openMenu("ユーザー admin2 の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "管理者から外す" }));
    await answerConfirm("ユーザー「admin2」を管理者から外してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(userApi.updateUserRoleApi).toHaveBeenCalledWith(3, { isAdmin: false });
    });
  });
});
