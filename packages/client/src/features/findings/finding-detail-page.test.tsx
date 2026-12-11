// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type React from "react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import * as findingOptionsApi from "../../shared/api/finding-options";
import { findingOptionsQuery } from "../../shared/components/finding-content/finding-ref-scope";
import { toast } from "../../shared/components/toast";
import { buildFinding } from "../../test/fixtures";
import {
  answerConfirm,
  createTestQueryClient,
  openMenu,
  renderWithProviders,
} from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as usersApi from "../users/api";
import * as findingApi from "./api";
import { FindingDetailPage } from "./pages/finding-detail-page";

vi.mock("../../shared/components/toast", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  fetchFindingsApi: vi.fn(),
  fetchDomainFindingsApi: vi.fn(),
  fetchFindingApi: vi.fn(),
  createFindingApi: vi.fn(),
  updateFindingApi: vi.fn(),
  progressFindingApi: vi.fn(),
  assignFindingApi: vi.fn(),
  assignReviewerApi: vi.fn(),
  deleteFindingApi: vi.fn(),
  restoreFindingApi: vi.fn(),
}));

vi.mock("../../shared/api/finding-options", () => ({ fetchFindingOptionsApi: vi.fn() }));

vi.mock("../users/api", () => ({
  fetchUsersApi: vi.fn(),
  fetchUserOptionsApi: vi.fn().mockResolvedValue([]),
  fetchUserApi: vi.fn(),
  createUserApi: vi.fn(),
  deleteUserApi: vi.fn(),
}));

const mockUserOptions = [
  { id: 1, label: "diagnoser" },
  { id: 2, label: "reviewer" },
  { id: 3, label: "other-user" },
  { id: 99, label: "admin" },
];

const mockFinding = buildFinding();

/** 進捗を変えるボタンの名前 */
const PROGRESS_BUTTON = /診断を開始|レビューを依頼|レビューを完了|に戻す/;

/** 担当者・レビュアーの欄で人を選ぶ */
async function chooseUser(field: "担当者" | "レビュアー", name: string) {
  fireEvent.click(await screen.findByRole("button", { name: field }));
  fireEvent.click(await screen.findByRole("option", { name }));
}

/** 進捗のボタンが表示されたまま押せず、フォーカスすると理由を示す */
async function expectProgressBlocked(name: string, reason: string) {
  const button = await screen.findByRole("button", { name });
  expect(button).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(button);
  expect(findingApi.progressFindingApi).not.toHaveBeenCalled();
  fireEvent.focus(button);
  expect(await screen.findByRole("tooltip")).toHaveTextContent(reason);
  fireEvent.blur(button);
  await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
}

describe("FindingDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue(mockFinding);
    vi.mocked(usersApi.fetchUserOptionsApi).mockResolvedValue(mockUserOptions);
  });

  it("renders finding details including risk evaluation, locations, and steps", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    // 被害度・実現度は一覧と同じく段階の色で示す
    expect(screen.getByText("中").className).toContain("text-severity-medium-text");
    expect(screen.getAllByText("高").map((el) => el.className)).toContainEqual(
      expect.stringContaining("text-feasibility-high-text"),
    );
    expect(screen.getByText("診断中")).toBeInTheDocument();
    expect(screen.getByText("セッションハイジャックの恐れ")).toBeInTheDocument();
    expect(screen.getByText("GET https://example.com/search（q）")).toBeInTheDocument();
    expect(screen.getByText("検索ボックスにpayloadを入力する")).toBeInTheDocument();
    expect(screen.getByText("HTMLエスケープの徹底")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "編集" })).toBeInTheDocument();
  });

  it("未検出では評価の理由と対策方法を出さない（報告書と同じ）", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({ ...mockFinding, notFound: true });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    expect(await screen.findByRole("heading", { name: "説明" })).toBeInTheDocument();
    for (const name of ["被害度の理由", "実現度の理由", "対策方法"]) {
      expect(screen.queryByRole("heading", { name })).not.toBeInTheDocument();
    }
  });

  it("取得に失敗したら、見つからない扱いにせずエラー内容を示す", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockRejectedValue(new Error("サーバーに接続できません"));

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに接続できません");
    expect(screen.queryByText("Findingが見つかりません。")).not.toBeInTheDocument();
  });

  it("発生箇所と参考文献が空なら、他の空欄と同じく「-」を表示する", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      locations: [],
      references: [],
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await screen.findByRole("heading", { level: 1, name: "XSS脆弱性の検証" });
    expect(screen.getAllByText("-")).toHaveLength(2);
  });

  it("存在しない Finding は見つからないと表示する", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockRejectedValue(
      new ApiError(404, { error: "Findingが見つかりません" }, "Findingが見つかりません"),
    );

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/999" },
    );

    expect(await screen.findByText("Findingが見つかりません。")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("見出しと項目名を表示する", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
    ).toBeInTheDocument();
    // パンくずからドメインとドメインの Finding 一覧へ戻れる
    const crumbs = within(screen.getByRole("navigation", { name: "パンくずリスト" }));
    expect(crumbs.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/domains",
      "/domains/10",
      "/domains/10/findings",
    ]);
    // 進捗は4段階のうち今の段階を示す
    const steps = within(screen.getByRole("group", { name: "進捗" })).getAllByRole("listitem");
    expect(steps[1]).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("link", { name: "報告書のプレビュー" })).toHaveAttribute(
      "href",
      "/findings/1/report",
    );
  });

  it("renders every text field as Markdown, same as the report", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      severityReason: "**深刻度理由**",
      feasibilityReason: "**可能性理由**",
      reproductionSteps: ["**手順本文**"],
      solutions: "**対策本文**",
      otherRemarks: "**備考本文**",
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    for (const text of ["深刻度理由", "可能性理由", "手順本文", "対策本文", "備考本文"]) {
      expect((await screen.findByText(text)).tagName).toBe("STRONG");
    }
  });

  it("Finding の参照は、参照先の今のタイトルで詳細へのリンクにし、クリックではページを読み込み直さずに参照先の画面へ移る", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      description: "詳細は [旧題](finding:2) を参照。[消えた題](finding:9)",
    });
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockResolvedValue([
      { id: 2, title: "CSRF", notFound: true },
    ]);
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
        <Route path="/findings/2" element={<p>移動先</p>} />
      </Routes>,
      { route: "/findings/1" },
    );

    const link = await screen.findByRole("link", { name: "[未検出] CSRF" });
    expect(link).toHaveAttribute("href", "/findings/2");
    expect(findingOptionsApi.fetchFindingOptionsApi).toHaveBeenCalledWith(mockFinding.domainId);
    expect(screen.getByText(/消えた題/)).not.toHaveAttribute("href");
    fireEvent.click(link);
    expect(await screen.findByText("移動先")).toBeInTheDocument();
  });

  it("参照先を読めなければ、参照を [ ] の中の文字で表示して通知を 1 つ出し、再試行のあいだも残して画面を離れたら閉じる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      description: "詳細は [旧題](finding:2) を参照。",
      solutions: "[旧題](finding:2)",
    });
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockRejectedValue(new Error("down"));
    const { unmount } = renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "参照先のFindingを取得できません",
        expect.objectContaining({ description: expect.stringContaining("[ ] の中の文字") }),
      ),
    );
    expect(screen.getAllByText(/旧題/).every((element) => !element.closest("a"))).toBe(true);
    expect(new Set(vi.mocked(toast.error).mock.calls.map((call) => call[1]?.id)).size).toBe(1);

    // 再試行の応答を待たせ、そのあいだボタンを処理中にした通知を残す
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockReturnValue(new Promise(() => {}));
    const lastAction = () =>
      vi.mocked(toast.error).mock.lastCall?.[1]?.action as React.ReactElement;
    render(lastAction());
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));
    await waitFor(() => expect((lastAction().props as { pending?: boolean }).pending).toBe(true));
    expect(toast.dismiss).not.toHaveBeenCalled();
    unmount();
    expect(toast.dismiss).toHaveBeenCalledWith(vi.mocked(toast.error).mock.lastCall?.[1]?.id);
  });

  it("前に失敗していても、開いた画面の読み込みが終わるまでは通知しない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      description: "[旧題](finding:2)",
    });
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockRejectedValueOnce(new Error("down"));
    const queryClient = createTestQueryClient();
    await expect(queryClient.fetchQuery(findingOptionsQuery(mockFinding.domainId))).rejects.toThrow(
      "down",
    );
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockResolvedValue([
      { id: 2, title: "CSRF", notFound: false },
    ]);
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1", queryClient },
    );
    await screen.findByRole("link", { name: "CSRF" });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("前に読んだ参照先で表示できているあいだは、取り直しに失敗しても通知しない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      description: "[旧題](finding:2)",
    });
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockResolvedValueOnce([
      { id: 2, title: "CSRF", notFound: false },
    ]);
    const { queryClient } = renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );
    await screen.findByRole("link", { name: "CSRF" });

    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockRejectedValue(new Error("down"));
    await queryClient.refetchQueries({ queryKey: ["findings", "options"] });
    expect(findingOptionsApi.fetchFindingOptionsApi).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("link", { name: "CSRF" })).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("本文に参照が無ければ参照の候補を読まない", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );
    await screen.findByRole("heading", { level: 1, name: "XSS脆弱性の検証" });
    expect(findingOptionsApi.fetchFindingOptionsApi).not.toHaveBeenCalled();
  });

  it("hides edit button when current user is not assigned and not admin", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "other-user", isAdmin: false },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    expect(screen.queryByRole("link", { name: "編集" })).not.toBeInTheDocument();
  });

  it("allows assignee to advance status from WIP to COMPLETED", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(findingApi.progressFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "COMPLETED",
      version: 3,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    const advanceButton = await screen.findByRole("button", { name: "レビューを依頼" });
    expect(advanceButton).toBeInTheDocument();
    fireEvent.click(advanceButton);

    await waitFor(() => {
      expect(findingApi.progressFindingApi).toHaveBeenCalledWith(1, {
        action: "next",
        version: 2,
      });
    });
  });

  it("denies assignee from advancing COMPLETED to REVIEWED", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "COMPLETED",
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await expectProgressBlocked("レビューを完了", "レビュアー・管理者が進められます");
  });

  it("allows reviewer to advance COMPLETED to REVIEWED", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "reviewer", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "COMPLETED",
      version: 3,
    });
    vi.mocked(findingApi.progressFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "REVIEWED",
      version: 4,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    const reviewButton = await screen.findByRole("button", {
      name: "レビューを完了",
    });
    expect(reviewButton).toBeInTheDocument();
    fireEvent.click(reviewButton);

    await waitFor(() => {
      expect(findingApi.progressFindingApi).toHaveBeenCalledWith(1, {
        action: "next",
        version: 3,
      });
    });
  });

  it("allows admin to change assignee", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.assignFindingApi).mockResolvedValue({
      ...mockFinding,
      assignedUserId: 3,
      assignedUser: { id: 3, username: "other-user", isAdmin: false },
      version: 3,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await chooseUser("担当者", "other-user");

    await waitFor(() => {
      expect(findingApi.assignFindingApi).toHaveBeenCalledWith(1, {
        assignedUserId: 3,
        version: 2,
      });
    });
    // 選んだ時点で保存し、成功は欄の横に示す（通知は出さない）
    expect(await screen.findByText("保存しました")).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
    // 詳細画面には保存ボタンが無いので、すぐに保存されることをわざわざ示さない
    expect(screen.queryByText("変更はすぐに保存されます")).not.toBeInTheDocument();
  });

  it("allows assignee to change reviewer", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(findingApi.assignReviewerApi).mockResolvedValue({
      ...mockFinding,
      reviewerUserId: 3,
      reviewerUser: { id: 3, username: "other-user", isAdmin: false },
      version: 3,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await chooseUser("レビュアー", "other-user");

    await waitFor(() => {
      expect(findingApi.assignReviewerApi).toHaveBeenCalledWith(1, {
        reviewerUserId: 3,
        version: 2,
      });
    });
  });

  it("allows assignee to revert status from WIP to NOT_STARTED", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(findingApi.progressFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "NOT_STARTED",
      version: 3,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    const revertButton = await screen.findByRole("button", { name: "未着手に戻す" });
    fireEvent.click(revertButton);

    await waitFor(() => {
      expect(findingApi.progressFindingApi).toHaveBeenCalledWith(1, {
        action: "prev",
        version: 2,
      });
    });
  });

  it("allows reviewer to revert status from REVIEWED to COMPLETED", async () => {
    // COMPLETED -> WIP はレビュアーには許されない
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "reviewer", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "REVIEWED",
      version: 3,
    });
    vi.mocked(findingApi.progressFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "COMPLETED",
      version: 4,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    const revertButton = await screen.findByRole("button", { name: /戻す/ });
    fireEvent.click(revertButton);

    await waitFor(() => {
      expect(findingApi.progressFindingApi).toHaveBeenCalledWith(1, {
        action: "prev",
        version: 3,
      });
    });
  });

  it("レビュアーには COMPLETED からの差し戻しを押させず、理由を示す", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "reviewer", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "COMPLETED",
      version: 3,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });
    await expectProgressBlocked("診断中に戻す", "担当者・管理者が戻せます");
  });

  it("displays error toast and refetches finding when 409 Conflict occurs during progress", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(findingApi.progressFindingApi).mockRejectedValue(
      new Error("他のユーザーによって更新されました。画面を再読み込みしてください。"),
    );

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    const advanceButton = await screen.findByRole("button", { name: "レビューを依頼" });
    fireEvent.click(advanceButton);

    await waitFor(() => {
      // 409 エラーの後に最新データの取り直し（invalidateQueries）が呼ばれる
      expect(findingApi.fetchFindingApi).toHaveBeenCalledTimes(2);
    });
  });

  it("担当外の人には、進捗のボタンを押させずに理由を示し、担当者・レビュアーを名前で示す", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 3, username: "other-user", isAdmin: false },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await expectProgressBlocked("レビューを依頼", "担当者・管理者が進められます");
    await expectProgressBlocked("未着手に戻す", "担当者・管理者が戻せます");
    expect(screen.queryByRole("button", { name: /^担当者( |$)/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^レビュアー( |$)/ })).not.toBeInTheDocument();
    const info = screen.getByRole("complementary", { name: "Findingの情報" });
    expect(within(info).getByText("diagnoser")).toBeInTheDocument();
    expect(within(info).getByText("reviewer")).toBeInTheDocument();
  });

  it("disables assigning self as reviewer in reviewer select and disables reviewer as assignee in assignee select", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    // mockFinding の担当者は diagnoser、レビュアーは reviewer。もう一方で選ばれている人は選択肢に出さない
    fireEvent.click(await screen.findByRole("button", { name: /^担当者( |$)/ }));
    expect(await screen.findByRole("option", { name: "未割当" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "reviewer" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "検索" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /^レビュアー( |$)/ }));
    expect(await screen.findByRole("option", { name: "other-user" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "diagnoser" })).not.toBeInTheDocument();
  });

  it("未割当を選ぶとレビュアーを外す", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.assignReviewerApi).mockResolvedValue({
      ...mockFinding,
      reviewerUserId: null,
      reviewerUser: null,
      version: 3,
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await chooseUser("レビュアー", "未割当");
    await waitFor(() =>
      expect(findingApi.assignReviewerApi).toHaveBeenCalledWith(1, {
        reviewerUserId: null,
        version: 2,
      }),
    );
  });

  it("レビュアーが未割当なら注意を出すが、進捗のボタンは押せる", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      reviewerUserId: null,
      reviewerUser: null,
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    expect(await screen.findByText("レビュアーが未割当です")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "レビューを依頼" })).toBeEnabled();
  });

  it("担当者が未割当なら、担当外の人には担当者の未割当を理由として示す", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 3, username: "other-user", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      assignedUserId: null,
      assignedUser: null,
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await expectProgressBlocked("レビューを依頼", "担当者が未割当です");
  });

  it("レビュアーが未割当なら、担当者にはレビューの完了を押させず、その理由を示す", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "COMPLETED",
      reviewerUserId: null,
      reviewerUser: null,
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await expectProgressBlocked("レビューを完了", "レビュアーが未割当です");
    expect(screen.getByRole("button", { name: "診断中に戻す" })).not.toHaveAttribute(
      "aria-disabled",
    );
  });

  it("shows delete button for admin and executes delete when confirmed", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.deleteFindingApi).mockResolvedValue({ success: true, id: 1 });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await openMenu("その他の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm("Finding「XSS脆弱性の検証」を削除してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(findingApi.deleteFindingApi).toHaveBeenCalledWith(1);
    });
  });

  it("does not execute delete when confirm dialog is cancelled", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await openMenu("その他の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await answerConfirm(/XSS脆弱性の検証/, "cancel");
    expect(findingApi.deleteFindingApi).not.toHaveBeenCalled();
  });

  it("一般のユーザーの「…」メニューは更新履歴だけで、削除は出さない", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await openMenu("その他の操作");
    expect(await screen.findByRole("menuitem", { name: "更新履歴" })).toHaveAttribute(
      "href",
      "/findings/1/history",
    );
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
  });

  it("navigates to domain page when delete succeeds", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.deleteFindingApi).mockResolvedValue({ success: true, id: 1 });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
        <Route
          path="/domains/:id/findings"
          element={<div data-testid="domain-page">Domain Page</div>}
        />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await openMenu("その他の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm(/XSS脆弱性の検証/, "confirm");

    await waitFor(() => {
      expect(screen.getByTestId("domain-page")).toBeInTheDocument();
    });
  });

  it("shows error toast and does not navigate when delete fails", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.deleteFindingApi).mockRejectedValue(new Error("削除権限がありません"));

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
        <Route
          path="/domains/:id/findings"
          element={<div data-testid="domain-page">Domain Page</div>}
        />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    await openMenu("その他の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm(/XSS脆弱性の検証/, "confirm");

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Findingの削除に失敗しました", {
        description: "削除権限がありません",
      });
    });
    expect(screen.queryByTestId("domain-page")).not.toBeInTheDocument();
  });

  it("displays warning banner and hides edit/workflow buttons when finding is deleted", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "XSS脆弱性の検証" }),
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/このFindingは削除されています/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /編集/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /復元/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /を削除$/ })).not.toBeInTheDocument();
  });

  it("担当者の保存中は、担当者・レビュアーの欄をフォーカスを残したまま開けなくする", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.assignFindingApi).mockReturnValue(new Promise(() => {}));

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await chooseUser("担当者", "other-user");
    const assignee = screen.getByRole("button", { name: /^担当者( |$)/ });
    await waitFor(() => expect(assignee).toHaveAttribute("aria-disabled", "true"));
    expect(assignee).not.toBeDisabled();
    expect(assignee).toHaveFocus();
    const reviewer = screen.getByRole("button", { name: /^レビュアー( |$)/ });
    expect(reviewer).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(reviewer);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("削除の処理中は、進捗や担当者の変更を受け付けない", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.deleteFindingApi).mockReturnValue(new Promise(() => {}));

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await openMenu("その他の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm(/XSS脆弱性の検証/, "confirm");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "レビューを依頼" })).toBeDisabled();
    });
    expect(screen.getByRole("button", { name: /^レビュアー( |$)/ })).toBeDisabled();
  });

  it("allows admin to restore a deleted finding", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    });
    vi.mocked(findingApi.restoreFindingApi).mockResolvedValue({
      ...mockFinding,
      deleted: false,
      deletedAt: null,
      version: 3,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id" element={<FindingDetailPage />} />
      </Routes>,
      { route: "/findings/1" },
    );

    await waitFor(() => {
      expect(screen.getByText(/このFindingは削除されています/)).toBeInTheDocument();
    });

    const restoreButton = screen.getByRole("button", { name: /復元/ });
    fireEvent.click(restoreButton);

    await answerConfirm("Finding「XSS脆弱性の検証」を復元してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(findingApi.restoreFindingApi).toHaveBeenCalledWith(1);
      expect(toast.success).toHaveBeenCalledWith("Findingを復元しました");
    });
  });
});
