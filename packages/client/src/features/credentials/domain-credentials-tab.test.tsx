// @vitest-environment jsdom
import type { CredentialResponse } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import {
  answerConfirm,
  chooseInCombobox,
  openMenu,
  renderWithProviders,
} from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as authzApi from "../authz/api";
import * as domainApi from "../domains/api";
import * as credentialApi from "./api";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));
vi.mock("../authz/api", () => ({ fetchRolesApi: vi.fn() }));
vi.mock("../users/api", () => ({
  fetchUserOptionsApi: vi.fn().mockResolvedValue([
    { id: 2, label: "bob" },
    { id: 1, label: "user1" },
  ]),
}));
vi.mock("./api", () => ({
  fetchCredentialsApi: vi.fn(),
  createCredentialApi: vi.fn(),
  updateCredentialApi: vi.fn(),
  deleteCredentialApi: vi.fn(),
  bulkDeleteCredentialsApi: vi.fn(),
}));

const credential = (overrides: Partial<CredentialResponse>): CredentialResponse => ({
  id: 1,
  domainId: 1,
  username: "tester",
  password: "pass",
  note: "",
  role: null,
  users: [],
  updatedAt: "2026-10-01T00:00:00.000Z",
  ...overrides,
});

const renderAt = (route: string) =>
  renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "user1", isAdmin: false },
  });
  vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
    id: 1,
    name: "対象",
    description: "",
    url: "https://app.example.com/",
    startDate: "2026-09-01",
    endDate: "2026-09-30",
    surveyItems: [],
    attributeIds: [],
    createdAt: "2026-09-01T00:00:00.000Z",
    deleted: false,
    deletedAt: null,
  });
  vi.mocked(authzApi.fetchRolesApi).mockResolvedValue([
    { id: 1, name: "管理者", sortOrder: 0 },
    { id: 2, name: "一般", sortOrder: 1 },
  ]);
});

describe("アカウントタブ", () => {
  it("追加ではロールと使用者を id で送る", async () => {
    vi.mocked(credentialApi.fetchCredentialsApi).mockResolvedValue([]);
    vi.mocked(credentialApi.createCredentialApi).mockResolvedValue(credential({ id: 5 }));
    renderAt("/domains/1/credentials");

    await screen.findByText("アカウントはまだありません。");
    fireEvent.click(screen.getByRole("button", { name: "アカウントを追加" }));
    const panel = await screen.findByRole("complementary", { name: "アカウントの追加" });
    fireEvent.change(within(panel).getByLabelText(/ユーザー名/), { target: { value: "alice" } });
    fireEvent.change(within(panel).getByLabelText(/パスワード/), { target: { value: " p " } });
    const role = within(panel).getByLabelText("ロール");
    await within(role).findByRole("option", { name: "一般" });
    fireEvent.change(role, { target: { value: "2" } });
    await chooseInCombobox(within(panel).getByRole("button", { name: "使用者" }), "bob");
    fireEvent.click(within(panel).getByRole("button", { name: "アカウントを追加" }));

    await waitFor(() =>
      expect(credentialApi.createCredentialApi).toHaveBeenCalledWith(1, {
        username: "alice",
        password: " p ",
        note: "",
        roleId: 2,
        userIds: [2],
      }),
    );
  });

  it("選択肢に無いロールと使用者も表示し、そのまま保存できる", async () => {
    vi.mocked(credentialApi.fetchCredentialsApi).mockResolvedValue([
      credential({
        role: { id: 3, name: "旧ロール", deleted: true },
        // 選択肢（fetchUserOptionsApi）に無いユーザー
        users: [{ id: 9, username: "carol" }],
      }),
    ]);
    vi.mocked(credentialApi.updateCredentialApi).mockImplementation(async (_id, params) =>
      credential({ password: params.password }),
    );
    renderAt("/domains/1/credentials?credential=1");

    const panel = await screen.findByRole("complementary", { name: "tester" });
    expect(within(panel).getByLabelText("ロール")).toHaveDisplayValue("旧ロール（削除済み）");
    expect(within(panel).getByText("carol")).toBeInTheDocument();
    fireEvent.change(within(panel).getByLabelText(/パスワード/), { target: { value: "new" } });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(credentialApi.updateCredentialApi).toHaveBeenCalledWith(1, {
        username: "tester",
        password: "new",
        note: "",
        roleId: 3,
        userIds: [9],
      }),
    );
  });

  it("行の「…」から開いているアカウントを削除したらパネルを閉じ、ほかの行の削除では閉じない", async () => {
    vi.mocked(credentialApi.fetchCredentialsApi).mockResolvedValue([
      credential({ id: 1, username: "alice" }),
      credential({ id: 2, username: "bob" }),
    ]);
    vi.mocked(credentialApi.deleteCredentialApi).mockResolvedValue(undefined as never);
    renderAt("/domains/1/credentials?credential=1");
    const panel = await screen.findByRole("complementary", { name: "alice" });

    await openMenu("アカウント bob の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm("アカウント「bob」を削除してもよろしいですか？", "confirm");
    await waitFor(() => expect(credentialApi.deleteCredentialApi).toHaveBeenCalledWith(2));
    expect(panel).toBeInTheDocument();

    await openMenu("アカウント alice の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm("アカウント「alice」を削除してもよろしいですか？", "confirm");
    await waitFor(() => expect(panel).not.toBeInTheDocument());
  });

  it("ロールとユーザー名の列で検索する", async () => {
    vi.mocked(credentialApi.fetchCredentialsApi).mockResolvedValue([
      credential({ id: 1, username: "alice", role: { id: 1, name: "管理者", deleted: false } }),
      credential({ id: 2, username: "bob", users: [{ id: 2, username: "bob" }] }),
    ]);
    renderAt("/domains/1/credentials?role=1");
    const table = await screen.findByRole("table", { name: "アカウント一覧" });
    await within(table).findByRole("link", { name: "alice" });
    expect(within(table).queryByRole("link", { name: "bob" })).not.toBeInTheDocument();

    fireEvent.change(within(table).getByRole("combobox", { name: "ロールで検索" }), {
      target: { value: "" },
    });
    fireEvent.change(within(table).getByRole("searchbox", { name: "ユーザー名で検索" }), {
      target: { value: "BO" },
    });
    await waitFor(() =>
      expect(within(table).queryByRole("link", { name: "alice" })).not.toBeInTheDocument(),
    );
    expect(within(table).getByRole("link", { name: "bob" })).toBeInTheDocument();
  });
});
