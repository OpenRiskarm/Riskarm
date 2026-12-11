// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../../shared/components/toast";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as findingApi from "./api";
import { FindingTable, useFindingListParams } from "./components/finding-table";
import { FindingListPage } from "./pages/finding-list-page";
import {
  useAssignFindingMutation,
  useAssignReviewerMutation,
  useFindingsQuery,
} from "./use-findings";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("../domains/api", () => ({
  fetchDomainOptionsApi: vi.fn().mockResolvedValue([]),
}));

vi.mock("./api", () => ({
  fetchFindingsApi: vi.fn(),
  fetchFindingApi: vi.fn(),
  deleteFindingApi: vi.fn(),
  bulkDeleteFindingsApi: vi.fn(),
  bulkRestoreFindingsApi: vi.fn(),
  bulkAssignFindingsApi: vi.fn(),
  bulkAssignReviewerApi: vi.fn(),
  assignFindingApi: vi.fn(),
  assignReviewerApi: vi.fn(),
}));

vi.mock("../users/api", () => ({
  fetchUserOptionsApi: vi.fn().mockResolvedValue([
    { id: 1, label: "admin" },
    { id: 2, label: "member" },
    { id: 3, label: "other" },
  ]),
}));

const finding = (
  id: number,
  assignee: { id: number; username: string } | null,
): findingApi.FindingListItem => ({
  id,
  title: `Finding ${id}`,
  domainId: 10,
  assignedUserId: assignee?.id ?? null,
  reviewerUserId: null,
  status: "WIP",
  notFound: false,
  severity: "高",
  feasibility: "高",
  riskLevel: "緊急",
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  deleted: false,
  deletedAt: null,
  domain: { id: 10, name: "example.com", deleted: false },
  assignedUser: assignee && { ...assignee, isAdmin: false },
  reviewerUser: null,
});

const member = { id: 2, username: "member" };
const findings = [finding(1, member), finding(2, { id: 3, username: "other" })];

const signIn = (user: { id: number; username: string; isAdmin: boolean }) =>
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({ user });

const clickToastAction = (options: unknown) => {
  const { unmount } = render((options as { action: React.ReactElement }).action);
  fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));
  unmount();
};

const bar = () => screen.getByRole("group", { name: "選択したFindingの一括操作" });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(findings));
});

describe("Finding の一括操作", () => {
  it("行を選ぶまでは件数を示し、操作は押せない", async () => {
    signIn({ id: 1, username: "admin", isAdmin: true });
    renderWithProviders(<FindingListPage />);
    await screen.findByRole("link", { name: "Finding 1" });

    expect(within(bar()).getByText("2件")).toBeInTheDocument();
    for (const name of ["削除", "担当者を変更", "レビュアーを変更", "選択を解除"]) {
      expect(within(bar()).getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
    }

    fireEvent.click(screen.getByRole("checkbox", { name: "Finding 1 を選択" }));
    expect(within(bar()).getByText("1件を選択中")).toBeInTheDocument();
    expect(within(bar()).getByRole("button", { name: "削除" })).not.toHaveAttribute(
      "aria-disabled",
    );
  });

  it("管理者以外は担当の Finding だけを選べ、削除と担当者の変更は出さず、自分をレビュアーに選べない", async () => {
    signIn({ id: 2, username: "member", isAdmin: false });
    renderWithProviders(<FindingListPage />);
    await screen.findByRole("link", { name: "Finding 2" });

    const blocked = screen.getByRole("checkbox", { name: "Finding 2 を選択" });
    expect(blocked).toHaveAttribute("aria-disabled", "true");
    expect(blocked).toHaveAccessibleDescription("担当しているFindingだけを選べます");
    expect(screen.getByRole("checkbox", { name: "Finding 1 を選択" })).not.toHaveAttribute(
      "aria-disabled",
    );
    expect(within(bar()).queryByRole("button", { name: "削除" })).not.toBeInTheDocument();
    expect(within(bar()).queryByRole("button", { name: "担当者を変更" })).not.toBeInTheDocument();

    vi.mocked(findingApi.bulkAssignReviewerApi).mockResolvedValue({
      changes: [{ id: 1, previous: null }],
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Finding 1 を選択" }));
    await openMenu("レビュアーを変更");
    const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
    expect(items).toEqual(["未割当", "admin", "other"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "other" }));
    await waitFor(() =>
      expect(findingApi.bulkAssignReviewerApi).toHaveBeenCalledWith({
        findingIds: [1],
        reviewerUserId: 3,
      }),
    );
  });

  it("確認してから削除し、トーストの「元に戻す」で削除した Finding を復元する", async () => {
    signIn({ id: 1, username: "admin", isAdmin: true });
    const success = vi.spyOn(toast, "success");
    // 2 は確認の間に他のユーザーが削除した
    vi.mocked(findingApi.bulkDeleteFindingsApi).mockResolvedValue({ deletedIds: [1] });
    vi.mocked(findingApi.bulkRestoreFindingsApi).mockResolvedValue({ restoredIds: [1] });
    renderWithProviders(<FindingListPage />);
    await screen.findByRole("link", { name: "Finding 1" });

    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    fireEvent.click(within(bar()).getByRole("button", { name: "削除" }));
    await answerConfirm("Finding「Finding 1」「Finding 2」を削除してもよろしいですか？", "confirm");
    await waitFor(() => expect(findingApi.bulkDeleteFindingsApi).toHaveBeenCalledWith([1, 2]));
    await waitFor(() => expect(success).toHaveBeenCalled());
    const [message, options] = success.mock.lastCall ?? [];
    expect(message).toBe("2件中1件のFindingを削除しました。残りはすでに削除されていました");
    expect(within(bar()).getByText("2件")).toBeInTheDocument();

    clickToastAction(options);
    await waitFor(() => expect(findingApi.bulkRestoreFindingsApi).toHaveBeenCalledWith([1]));
  });

  it("担当者を変え、変えなかった行の件数を示し、元に戻すと変更前の担当者ごとに送る", async () => {
    signIn({ id: 1, username: "admin", isAdmin: true });
    const success = vi.spyOn(toast, "success");
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(
      listResponse([...findings, finding(3, null), finding(4, member)]),
    );
    vi.mocked(findingApi.bulkAssignFindingsApi).mockResolvedValue({
      changes: [
        { id: 1, previous: 2 },
        { id: 3, previous: null },
        { id: 4, previous: 2 },
      ],
    });
    renderWithProviders(<FindingListPage />);
    await screen.findByRole("link", { name: "Finding 4" });

    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    await openMenu("担当者を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "other" }));
    await waitFor(() =>
      expect(findingApi.bulkAssignFindingsApi).toHaveBeenCalledWith({
        findingIds: [1, 2, 3, 4],
        assignedUserId: 3,
      }),
    );
    await waitFor(() => expect(success).toHaveBeenCalled());
    const [message, options] = success.mock.lastCall ?? [];
    expect(message).toBe(
      "4件中3件の担当者を「other」にしました。残りはすでに「other」だったか、ほかのユーザーが削除・変更しました",
    );

    vi.mocked(findingApi.bulkAssignFindingsApi).mockReset().mockResolvedValue({ changes: [] });
    clickToastAction(options);
    await waitFor(() => expect(findingApi.bulkAssignFindingsApi).toHaveBeenCalledTimes(2));
    expect(findingApi.bulkAssignFindingsApi).toHaveBeenCalledWith({
      findingIds: [1, 4],
      assignedUserId: 2,
    });
    expect(findingApi.bulkAssignFindingsApi).toHaveBeenCalledWith({
      findingIds: [3],
      assignedUserId: null,
    });
  });

  it("一括変更した行の同じ欄を個別に変えたら、一括変更のトーストを閉じる。ほかの行や欄では閉じない", async () => {
    signIn({ id: 1, username: "admin", isAdmin: true });
    const success = vi.spyOn(toast, "success");
    const dismiss = vi.spyOn(toast, "dismiss");
    vi.mocked(findingApi.bulkAssignFindingsApi).mockResolvedValue({
      changes: [{ id: 1, previous: 2 }],
    });
    const { queryClient } = renderWithProviders(<FindingListPage />);
    await screen.findByRole("link", { name: "Finding 1" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Finding 1 を選択" }));
    await openMenu("担当者を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "other" }));
    await waitFor(() => expect(success).toHaveBeenCalled());
    const toastId = success.mock.lastCall?.[1]?.id;
    expect(toastId).toBeDefined();

    // 詳細画面やパネルの担当者・レビュアーの欄と同じ mutation で個別に変える
    vi.mocked(findingApi.assignFindingApi).mockResolvedValue(findings[1] as never);
    vi.mocked(findingApi.assignReviewerApi).mockResolvedValue(findings[0] as never);
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const otherRow = renderHook(() => useAssignFindingMutation(2), { wrapper });
    const otherField = renderHook(() => useAssignReviewerMutation(1), { wrapper });
    await act(() => otherRow.result.current.mutateAsync({ assignedUserId: 2, version: 1 }));
    await act(() => otherField.result.current.mutateAsync({ reviewerUserId: 2, version: 1 }));
    expect(dismiss).not.toHaveBeenCalledWith(toastId);

    // 元に戻すと、個別に変えた担当者まで変更前の値で上書きする
    const sameField = renderHook(() => useAssignFindingMutation(1), { wrapper });
    await act(() => sameField.result.current.mutateAsync({ assignedUserId: 2, version: 1 }));
    expect(dismiss).toHaveBeenCalledWith(toastId);
  });

  it("一括操作に失敗したら選択を残す", async () => {
    signIn({ id: 1, username: "admin", isAdmin: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findingApi.bulkAssignFindingsApi).mockRejectedValue(new Error("通信エラー"));
    renderWithProviders(<FindingListPage />);
    await screen.findByRole("link", { name: "Finding 1" });
    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    await openMenu("担当者を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "other" }));
    await waitFor(() => expect(findingApi.bulkAssignFindingsApi).toHaveBeenCalled());
    await waitFor(() =>
      expect(within(bar()).getByRole("button", { name: "担当者を変更" })).not.toHaveAttribute(
        "aria-disabled",
      ),
    );
    expect(within(bar()).getByText("2件を選択中")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Finding 1 を選択" })).toBeChecked();
  });

  it("取り直しで選べなくなった行は、選択から外して数えず送らない", async () => {
    signIn({ id: 2, username: "member", isAdmin: false });
    const mine = [finding(1, member), finding(3, member)];
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(listResponse(mine));
    vi.mocked(findingApi.bulkAssignReviewerApi).mockResolvedValue({ changes: [] });
    const { queryClient } = renderWithProviders(<FindingListPage />);
    await screen.findByRole("link", { name: "Finding 3" });
    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    expect(within(bar()).getByText("2件を選択中")).toBeInTheDocument();

    // ほかのユーザーが Finding 3 の担当者を変えた
    vi.mocked(findingApi.fetchFindingsApi).mockResolvedValue(
      listResponse([finding(1, member), finding(3, { id: 3, username: "other" })]),
    );
    await act(() => queryClient.invalidateQueries());
    await within(bar()).findByText("1件を選択中");
    expect(screen.getByRole("checkbox", { name: "Finding 3 を選択" })).not.toBeChecked();

    await openMenu("レビュアーを変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "other" }));
    await waitFor(() =>
      expect(findingApi.bulkAssignReviewerApi).toHaveBeenCalledWith({
        findingIds: [1],
        reviewerUserId: 3,
      }),
    );
  });

  it("readOnly の表（削除されたドメイン）では行を選べない", async () => {
    signIn({ id: 1, username: "admin", isAdmin: true });
    const ReadOnlyTable: React.FC = () => {
      const list = useFindingListParams();
      return <FindingTable query={useFindingsQuery(list.params)} list={list} readOnly />;
    };
    renderWithProviders(<ReadOnlyTable />);
    await screen.findByRole("link", { name: "Finding 1" });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: "選択したFindingの一括操作" }),
    ).not.toBeInTheDocument();
  });
});
