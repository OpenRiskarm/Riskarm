// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { findingsKeys } from "../../shared/api/query-keys";
import * as revisionApi from "../../shared/components/revision-history/revision-api";
import { toast } from "../../shared/components/toast";
import { buildFinding } from "../../test/fixtures";
import { answerConfirm, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import { MISSING_ENDPOINT } from "../endpoints/use-endpoints";
import * as findingApi from "./api";
import { FindingMetaFields } from "./components/finding-meta-fields";
import { FindingEditPage } from "./pages/finding-edit-page";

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
}));

vi.mock("../users/api", () => ({
  fetchUserOptionsApi: vi.fn().mockResolvedValue([
    { id: 1, label: "diagnoser" },
    { id: 2, label: "reviewer" },
  ]),
}));

vi.mock("../domains/api", () => ({
  fetchDomainApi: vi.fn().mockResolvedValue({ id: 1, url: "" }),
}));

vi.mock("../endpoints/api", () => ({ fetchEndpointOptionsApi: vi.fn().mockResolvedValue([]) }));

vi.mock("../../shared/components/revision-history/revision-api", () => ({
  fetchRevisionListApi: vi.fn(),
  fetchRevisionApi: vi.fn(),
}));

const mockFinding = buildFinding({
  title: "CSRF脆弱性",
  status: "NOT_STARTED",
  feasibility: "中",
  riskLevel: "中",
  reviewerUserId: null,
  reviewerUser: null,
  references: [],
  version: 3,
});

describe("FindingEditPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue(mockFinding);
  });

  it("renders edit form with existing finding data", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    await waitFor(() => {
      expect(screen.getByLabelText("タイトル")).toHaveValue("CSRF脆弱性");
    });

    expect(screen.getByRole("heading", { name: "Findingの編集: CSRF脆弱性" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^被害度 中・実現度 中（/ })).toBeChecked();
    // パンくずは詳細画面と同じ「ドメイン > ドメイン名 > Finding」の階層から始める
    const crumbs = within(screen.getByRole("navigation", { name: "パンくずリスト" }));
    expect(crumbs.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/domains",
      "/domains/10",
      "/domains/10/findings",
      "/findings/1",
    ]);
  });

  it("レビュアーを変えた後の保存は変更後のバージョンで送る", async () => {
    vi.mocked(findingApi.assignReviewerApi).mockResolvedValue({
      ...mockFinding,
      reviewerUserId: 2,
      reviewerUser: { id: 2, username: "reviewer", isAdmin: false },
      version: 4,
    });
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue({ ...mockFinding, version: 5 });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
        <Route path="/findings/:id" element={<p>詳細</p>} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    fireEvent.click(await screen.findByRole("button", { name: /^レビュアー( |$)/ }));
    // 保存ボタンのあるフォームの横なので、この欄は選んだ時点で保存されることを示す
    expect(screen.getByText("変更はすぐに保存されます")).toBeInTheDocument();
    // 編集中の値はフォームが示すので、情報欄に保存済みの危険度を並べない
    const info = screen.getByRole("complementary", { name: "Findingの情報" });
    expect(within(info).queryByText("危険度")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("option", { name: "reviewer" }));
    await waitFor(() =>
      expect(findingApi.assignReviewerApi).toHaveBeenCalledWith(1, {
        reviewerUserId: 2,
        version: 3,
      }),
    );

    await screen.findByText("保存しました");
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));
    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ version: 4 }),
      ),
    );
  });

  it("進捗を進めた後の保存は進めた後のバージョンで送り、競合しない", async () => {
    vi.mocked(findingApi.progressFindingApi).mockResolvedValue({
      ...mockFinding,
      status: "WIP",
      version: 4,
    });
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue({ ...mockFinding, version: 5 });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
        <Route path="/findings/:id" element={<p>詳細</p>} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    fireEvent.click(await screen.findByRole("button", { name: "診断を開始" }));
    await waitFor(() =>
      expect(findingApi.progressFindingApi).toHaveBeenCalledWith(1, {
        action: "next",
        version: 3,
      }),
    );
    await screen.findByRole("button", { name: "未着手に戻す" });
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));
    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ version: 4 }),
      ),
    );
  });

  it("フォームに未保存の変更がある間は進捗を動かせない", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    const advance = await screen.findByRole("button", { name: "診断を開始" });
    expect(advance).not.toHaveAttribute("aria-disabled");
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "直したタイトル" } });
    await waitFor(() => expect(advance).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(advance);
    expect(findingApi.progressFindingApi).not.toHaveBeenCalled();
  });

  it("進捗の更新中はフォームを保存できない", async () => {
    vi.mocked(findingApi.progressFindingApi).mockReturnValue(new Promise(() => {}));
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    fireEvent.click(await screen.findByRole("button", { name: "診断を開始" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Findingを保存" })).toHaveAttribute(
        "aria-busy",
        "true",
      ),
    );
  });

  // Enter による送信（暗黙の送信）は、欄の属するフォームで起きる
  it("担当者・レビュアーの欄は Finding のフォームに属さない", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    const info = await screen.findByRole("complementary", { name: "Findingの情報" });
    for (const control of info.querySelectorAll("input, button")) {
      expect((control as HTMLInputElement).form).toBeNull();
    }
  });

  it("未編集のフォームで進捗の更新が競合したら、上書きを案内せずに最新の内容を読み込み直す", async () => {
    // 復元か破棄かを選んでいない下書きは、読み込み直した後も選べるよう残す
    const draftKey = "riskarm:draft:v3:1:finding:1";
    localStorage.setItem(
      draftKey,
      JSON.stringify({
        savedAt: "2026-09-24T01:02:00.000Z",
        baseVersion: 3,
        values: { title: "下書き", version: 3 },
      }),
    );
    vi.mocked(findingApi.progressFindingApi).mockRejectedValue(
      new ApiError(409, { error: "競合" }, "競合"),
    );
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue({ ...mockFinding, version: 5 });
    const errorToast = vi.spyOn(toast, "error");
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
        <Route path="/findings/:id" element={<p>詳細</p>} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    const advance = await screen.findByRole("button", { name: "診断を開始" });
    const latest: findingApi.Finding = {
      ...mockFinding,
      title: "他の人が直したタイトル",
      status: "WIP",
      version: 4,
    };
    const pendingFetches: ((finding: findingApi.Finding) => void)[] = [];
    vi.mocked(findingApi.fetchFindingApi).mockImplementation(
      () => new Promise((resolve) => pendingFetches.push(resolve)),
    );
    advance.focus();
    fireEvent.click(advance);
    // 失敗した更新の後の取り直しを済ませ、編集画面が最新の内容を取り直している間
    await waitFor(() => expect(pendingFetches).toHaveLength(1));
    await act(async () => pendingFetches[0](latest));
    await waitFor(() => expect(pendingFetches).toHaveLength(2));
    await act(async () => {});
    // 読み込み直した内容で置き換わるまで、入力を受け付けない
    expect(screen.getByLabelText("タイトル")).toBeDisabled();
    expect(advance).toHaveAttribute("aria-busy", "true");
    await act(async () => pendingFetches[1](latest));
    await waitFor(() =>
      expect(screen.getByLabelText("タイトル")).toHaveValue("他の人が直したタイトル"),
    );
    expect(screen.getByLabelText("タイトル")).toBeEnabled();
    expect(screen.queryByText("更新の競合が検知されました")).not.toBeInTheDocument();
    // 最新の段階から操作させる。押したボタンのフォーカスは残す
    expect(screen.getByRole("button", { name: "レビューを依頼" })).toHaveFocus();
    expect(errorToast).not.toHaveBeenCalledWith("進捗の更新に失敗しました", expect.anything());
    expect(localStorage.getItem(draftKey)).not.toBeNull();
    expect(screen.getByRole("region", { name: "未保存の下書き" })).toBeInTheDocument();
    expect(
      screen.getByText(/下書きの保存後にサーバーの内容が更新されています/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "破棄" }));
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));
    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ title: "他の人が直したタイトル", version: 4 }),
      ),
    );
    errorToast.mockRestore();
  });

  it("編集中のフォームでレビュアーの変更が競合したら、保存の競合と同じ注意を出す", async () => {
    vi.mocked(findingApi.assignReviewerApi).mockRejectedValue(
      new ApiError(409, { error: "競合" }, "競合"),
    );
    const errorToast = vi.spyOn(toast, "error");
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    fireEvent.change(await screen.findByLabelText("タイトル"), {
      target: { value: "直したタイトル" },
    });
    fireEvent.click(await screen.findByRole("button", { name: /^レビュアー( |$)/ }));
    fireEvent.click(await screen.findByRole("option", { name: "reviewer" }));
    expect(await screen.findByText("更新の競合が検知されました")).toBeInTheDocument();
    expect(screen.getByLabelText("タイトル")).toHaveValue("直したタイトル");
    expect(errorToast).not.toHaveBeenCalledWith(
      "レビュアーの変更に失敗しました",
      expect.anything(),
    );
    errorToast.mockRestore();
  });

  it("進捗・担当者・レビュアーのどれも変えられない人には、すぐに保存される旨を出さない", async () => {
    renderWithProviders(
      <FindingMetaFields
        finding={{ ...mockFinding, assignedUserId: 5, assignedUser: null }}
        inForm
      />,
    );
    expect(await screen.findByRole("button", { name: "診断を開始" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.queryByText("変更はすぐに保存されます")).not.toBeInTheDocument();
  });

  it("displays error banner when 409 Conflict occurs on submission", async () => {
    vi.mocked(findingApi.updateFindingApi).mockRejectedValue(
      new ApiError(
        409,
        { error: "他のユーザーによって更新されました。画面を再読み込みしてください。" },
        "他のユーザーによって更新されました。画面を再読み込みしてください。",
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    await waitFor(() => {
      expect(screen.getByLabelText("タイトル")).toBeInTheDocument();
    });

    const submitBtn = screen.getByRole("button", { name: "Findingを保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("更新の競合が検知されました")).toBeInTheDocument();
      expect(screen.getByText(/入力はそのままです/)).toBeInTheDocument();
    });
  });

  it("レビュアーを変えた後に古いバージョンの下書きを復元して保存すると、下書きのバージョンで送って競合を示す", async () => {
    // バージョン 3 を開いたとき、バージョン 2 を元にした下書きが残っている
    localStorage.setItem(
      "riskarm:draft:v3:1:finding:1",
      JSON.stringify({
        savedAt: "2026-09-24T01:02:00.000Z",
        baseVersion: 2,
        values: { title: "古い下書き", version: 2 },
      }),
    );
    vi.mocked(findingApi.assignReviewerApi).mockResolvedValue({
      ...mockFinding,
      reviewerUserId: 2,
      reviewerUser: { id: 2, username: "reviewer", isAdmin: false },
      version: 4,
    });
    vi.mocked(findingApi.updateFindingApi).mockRejectedValue(
      new ApiError(409, { error: "競合" }, "競合"),
    );
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    fireEvent.click(await screen.findByRole("button", { name: /^レビュアー( |$)/ }));
    fireEvent.click(await screen.findByRole("option", { name: "reviewer" }));
    await screen.findByText("保存しました");
    fireEvent.click(screen.getByRole("button", { name: "復元" }));
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));

    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ title: "古い下書き", version: 2 }),
      ),
    );
    expect(await screen.findByText("更新の競合が検知されました")).toBeInTheDocument();
  });

  it("担当者・レビュアーの保存中はフォームを保存できない", async () => {
    vi.mocked(findingApi.assignReviewerApi).mockReturnValue(new Promise(() => {}));
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    fireEvent.click(await screen.findByRole("button", { name: /^レビュアー( |$)/ }));
    fireEvent.click(await screen.findByRole("option", { name: "reviewer" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Findingを保存" })).toHaveAttribute(
        "aria-busy",
        "true",
      ),
    );
  });

  it("handles reload conflict data when user confirms reload", async () => {
    vi.mocked(findingApi.updateFindingApi).mockRejectedValue(
      new ApiError(409, { error: "競合" }, "競合"),
    );

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    await waitFor(() => {
      expect(screen.getByLabelText("タイトル")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "捨てる入力" } });
    await waitFor(() =>
      expect(localStorage.getItem("riskarm:draft:v3:1:finding:1")).not.toBeNull(),
    );

    const submitBtn = screen.getByRole("button", { name: "Findingを保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("更新の競合が検知されました")).toBeInTheDocument();
    });

    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      title: "最新のCSRF脆弱性タイトル",
      version: 4,
    });

    const reloadBtn = screen.getByRole("button", { name: "最新データを読み込む" });
    fireEvent.click(reloadBtn);

    await answerConfirm("最新データを読み込みますか？", "confirm");
    await waitFor(() => {
      expect(screen.getByLabelText("タイトル")).toHaveValue("最新のCSRF脆弱性タイトル");
      expect(screen.queryByText("更新の競合が検知されました")).not.toBeInTheDocument();
    });
    // 入力を破棄して読み込み直したので、破棄した内容を復元候補として出さない
    expect(localStorage.getItem("riskarm:draft:v3:1:finding:1")).toBeNull();
    expect(screen.queryByRole("region", { name: "未保存の下書き" })).not.toBeInTheDocument();
  });

  it("allows re-submitting to overwrite with updated version after 409 conflict", async () => {
    vi.mocked(findingApi.updateFindingApi).mockRejectedValueOnce(
      new ApiError(409, { error: "競合" }, "競合"),
    );

    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      version: 4,
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
        <Route path="/findings/:id" element={<div>Finding Detail 1</div>} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    await waitFor(() => {
      expect(screen.getByLabelText("タイトル")).toBeInTheDocument();
    });

    const submitBtn = screen.getByRole("button", { name: "Findingを保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("更新の競合が検知されました")).toBeInTheDocument();
    });

    vi.mocked(findingApi.updateFindingApi).mockResolvedValueOnce({
      ...mockFinding,
      version: 5,
    });

    fireEvent.click(submitBtn);

    await waitFor(() => {
      // 内部で更新された version: 4 を乗せて再送されたことを検証
      expect(findingApi.updateFindingApi).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          version: 4,
        }),
      );
    });
  });

  it("保存中は入力不可にし、保存に成功したら下書きを消して詳細へ移る", async () => {
    let resolveSave!: (finding: findingApi.Finding) => void;
    vi.mocked(findingApi.updateFindingApi).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
        <Route path="/findings/:id" element={<div>Finding Detail 1</div>} />
      </Routes>,
      { route: "/findings/1/edit" },
    );
    const title = await screen.findByLabelText("タイトル");
    fireEvent.change(title, { target: { value: "直したタイトル" } });
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));
    await waitFor(() => expect(title).toBeDisabled());
    expect(await screen.findByRole("textbox", { name: "説明" })).toHaveAttribute(
      "contenteditable",
      "false",
    );

    resolveSave({ ...mockFinding, version: 4 });
    expect(await screen.findByText("Finding Detail 1")).toBeInTheDocument();
    expect(localStorage.getItem("riskarm:draft:v3:1:finding:1")).toBeNull();
  });

  it("取り直しで新しいバージョンが届いても、フォームに表示している内容のバージョンで送る（他の人の更新を上書きしない）", async () => {
    vi.mocked(findingApi.updateFindingApi).mockReturnValue(new Promise(() => {}));
    const { queryClient } = renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );
    await screen.findByLabelText("タイトル");
    // 他の人の更新で、裏の取り直しがバージョン 4 を返す
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({ ...mockFinding, version: 4 });
    await act(() => queryClient.refetchQueries({ queryKey: findingsKeys.detail(1) }));
    expect(queryClient.getQueryData(findingsKeys.detail(1))).toMatchObject({ version: 4 });
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));
    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ version: 3 }),
      ),
    );
  });

  it("削除済みの Finding は管理者でも編集画面を出さず、削除済みと示す", async () => {
    vi.mocked(findingApi.fetchFindingApi).mockResolvedValue({
      ...mockFinding,
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    });
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "admin", isAdmin: true },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    expect(await screen.findByText("削除されたFindingは編集できません")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "保存" })).not.toBeInTheDocument();
  });

  it("denies access when user does not have edit permission", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 99, username: "other", isAdmin: false },
    });

    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit" },
    );

    await waitFor(() => {
      expect(screen.getByText("このFindingの編集権限がありません")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Findingの詳細に戻る" })).toHaveAttribute(
        "href",
        "/findings/1",
      );
    });
  });
  it("?revision のバージョンの内容を入力に入れ、入力の元のバージョンのまま保存する", async () => {
    vi.mocked(revisionApi.fetchRevisionApi).mockResolvedValue({
      version: 1,
      snapshot: { ...mockFinding, title: "CSRF（旧）" },
    });
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue({ ...mockFinding, version: 4 });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
        <Route path="/findings/:id" element={<p>詳細</p>} />
      </Routes>,
      { route: "/findings/1/edit?revision=1" },
    );

    await waitFor(() => expect(screen.getByLabelText("タイトル")).toHaveValue("CSRF（旧）"));
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));

    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ title: "CSRF（旧）", version: 3 }),
      ),
    );
  });

  it("バージョンの発生箇所のうち、削除済みで今は紐づいていないエンドポイントは選び直させる", async () => {
    vi.mocked(revisionApi.fetchRevisionApi).mockResolvedValue({
      version: 1,
      snapshot: {
        ...mockFinding,
        locations: [
          {
            endpointId: 9,
            method: "POST",
            origin: "https://example.com",
            path: "/old",
            parameter: "token",
            role: null,
          },
        ],
      },
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit?revision=1" },
    );

    // サーバーは今の Finding に紐づいていない削除済みのエンドポイントを受け付けない
    expect(await screen.findByText(MISSING_ENDPOINT)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Findingを保存" }));
    await waitFor(() => expect(screen.getAllByText(MISSING_ENDPOINT).length).toBeGreaterThan(0));
    expect(findingApi.updateFindingApi).not.toHaveBeenCalled();
  });
  it("バージョンの診断項目のうち、削除済みで今は紐づいていないものは保存の前から外すよう示す", async () => {
    vi.mocked(revisionApi.fetchRevisionApi).mockResolvedValue({
      version: 1,
      snapshot: {
        ...mockFinding,
        testItems: [
          {
            id: 77,
            target: "ENDPOINT",
            endpointId: 1,
            method: "GET",
            path: "/search",
            perspective: { id: 7, title: "SQLi" },
            deleted: true,
          },
        ],
      },
    });
    renderWithProviders(
      <Routes>
        <Route path="/findings/:id/edit" element={<FindingEditPage />} />
      </Routes>,
      { route: "/findings/1/edit?revision=1" },
    );

    expect(
      await screen.findByText(
        "削除された診断項目は紐づけられません。「紐づけを編集」で外してください。",
      ),
    ).toBeInTheDocument();
    expect(findingApi.updateFindingApi).not.toHaveBeenCalled();
  });
});
