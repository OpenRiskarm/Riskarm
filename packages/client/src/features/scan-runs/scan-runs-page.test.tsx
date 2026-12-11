// @vitest-environment jsdom
import { MAX_SCAN_FILE_SIZE, type ScanRunResponse } from "@riskarm/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import { ApiError } from "../../shared/api/client";
import { scanRunsKeys } from "../../shared/api/query-keys";
import { toast } from "../../shared/components/toast";
import { formatDateTime } from "../../shared/utils/date";
import {
  answerConfirm,
  chooseInCombobox,
  createTestQueryClient,
  openMenu,
  renderWithProviders,
} from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as endpointApi from "../endpoints/api";
import * as scanApi from "./api";
import { ScanRunDetailPage } from "./pages/scan-run-detail-page";
import { fromDateTimeLocal } from "./schema";
import { useDeleteScanRunMutation, useScanRunQuery } from "./use-scan-runs";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));
vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));
vi.mock("../endpoints/api", () => ({ fetchEndpointOptionsApi: vi.fn() }));
vi.mock("../users/api", () => ({
  fetchUserOptionsApi: vi.fn().mockResolvedValue([
    { id: 2, label: "bob" },
    { id: 1, label: "user1" },
  ]),
}));
vi.mock("./api", () => ({
  fetchScanRunsApi: vi.fn(),
  fetchScanRunApi: vi.fn(),
  fetchScanToolsApi: vi.fn(),
  createScanRunApi: vi.fn(),
  updateScanRunApi: vi.fn(),
  deleteScanRunApi: vi.fn(),
  uploadScanFileApi: vi.fn(),
  downloadScanFileApi: vi.fn(),
  deleteScanFileApi: vi.fn(),
  bulkDeleteScanRunsApi: vi.fn(),
}));

const loginAs = (id: number, isAdmin = false) =>
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id, username: `user${id}`, isAdmin },
  });

const scanRun = (overrides: Partial<ScanRunResponse>): ScanRunResponse => ({
  id: 1,
  domainId: 1,
  tool: "nuclei",
  command: "",
  note: "",
  executedAt: "2026-10-01T01:00:00.000Z",
  createdBy: { id: 1, username: "user1" },
  version: 1,
  createdAt: "2026-10-01T01:00:00.000Z",
  updatedAt: "2026-10-01T01:00:00.000Z",
  endpoints: [],
  files: [],
  ...overrides,
});

const renderAt = (route: string) =>
  renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  loginAs(1);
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
  vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([
    {
      id: 7,
      label: "POST https://app.example.com/login",
      method: "POST",
      origin: "",
      path: "/login",
      split: false,
    },
  ]);
  vi.mocked(scanApi.fetchScanToolsApi).mockResolvedValue(["nuclei"]);
});

describe("スキャンタブ", () => {
  it("ツール・作成者・対象エンドポイントの列で検索する", async () => {
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([
      scanRun({ id: 1, tool: "nuclei" }),
      scanRun({
        id: 2,
        tool: "semgrep",
        createdBy: { id: 2, username: "bob" },
        endpoints: [{ id: 7, label: "POST /login", deleted: false }],
      }),
    ]);
    renderAt("/domains/1/scans");

    const table = await screen.findByRole("table", { name: "スキャン記録一覧" });
    await within(table).findByRole("link", { name: "semgrep" });
    const shownTools = () =>
      within(table)
        .queryAllByRole("link")
        .map((link) => link.textContent);

    fireEvent.change(screen.getByRole("combobox", { name: "ツールで検索" }), {
      target: { value: "nuclei" },
    });
    await waitFor(() => expect(shownTools()).toEqual(["nuclei"]));
    fireEvent.change(screen.getByRole("combobox", { name: "ツールで検索" }), {
      target: { value: "" },
    });

    // 作成者は、入力した文字の部分一致か、候補から選んだ人の id で検索する
    const createdBy = () => screen.getByRole("button", { name: /^作成者で検索/ });
    await chooseInCombobox(createdBy(), "BO");
    await waitFor(() => expect(shownTools()).toEqual(["semgrep"]));
    // 候補の読み込みより先に Enter を押すと名前の部分一致になるので、候補が出てから確定する
    fireEvent.click(createdBy());
    const search = await screen.findByRole("combobox", { name: "検索" });
    fireEvent.change(search, { target: { value: "user1" } });
    await screen.findByRole("option", { name: "user1" });
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(shownTools()).toEqual(["nuclei"]));
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get("createdById")).toBe("1"),
    );
    fireEvent.click(createdBy());
    fireEvent.click(
      within(await screen.findByRole("listbox")).getByRole("option", { name: "すべて" }),
    );
    await waitFor(() => expect(shownTools()).toEqual(["nuclei", "semgrep"]));

    fireEvent.change(screen.getByRole("searchbox", { name: "対象エンドポイントで検索" }), {
      target: { value: "login" },
    });
    await waitFor(() => expect(shownTools()).toEqual(["semgrep"]));
  });

  it("管理者以外は自分が作成した記録だけを選んで、ファイルごとまとめて削除できる", async () => {
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([
      scanRun({ id: 1, tool: "自分の記録" }),
      scanRun({ id: 2, tool: "他人の記録", createdBy: { id: 2, username: "user2" } }),
      scanRun({ id: 3, tool: "作成者の無い記録", createdBy: null }),
    ]);
    vi.mocked(scanApi.bulkDeleteScanRunsApi).mockResolvedValue({ deletedIds: [1] });
    renderAt("/domains/1/scans");

    const table = await screen.findByRole("table", { name: "スキャン記録一覧" });
    await within(table).findByRole("link", { name: "自分の記録" });
    for (const name of ["他人の記録", "作成者の無い記録"]) {
      expect(within(table).getByRole("checkbox", { name: `${name} を選択` })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
    fireEvent.click(within(table).getByRole("checkbox", { name: "このページをすべて選択" }));
    const bar = screen.getByRole("group", { name: "選択したスキャン記録の一括操作" });
    fireEvent.click(within(bar).getByRole("button", { name: "削除" }));
    await answerConfirm(
      `スキャン記録「自分の記録（${formatDateTime(scanRun({}).executedAt)}）」を削除してもよろしいですか？`,
      "confirm",
    );
    await waitFor(() => expect(scanApi.bulkDeleteScanRunsApi).toHaveBeenCalledWith([1]));
  });

  it("追加では入力を送り、作成した記録を開き直してファイルを添付できるようにする", async () => {
    const created = scanRun({ id: 5, tool: "ffuf" });
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([]);
    vi.mocked(scanApi.createScanRunApi).mockImplementation(async () => {
      vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([created]);
      return created;
    });
    renderAt("/domains/1/scans");

    fireEvent.click(await screen.findByRole("button", { name: "スキャン記録を追加" }));
    const panel = await screen.findByRole("complementary", { name: "スキャン記録の追加" });
    await chooseInCombobox(within(panel).getByRole("button", { name: /ツール/ }), "ffuf");
    fireEvent.change(within(panel).getByLabelText(/実行日時/), {
      target: { value: "2026-10-02T09:30" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "対象エンドポイントを追加" }));
    fireEvent.click(
      within(panel).getByRole("button", { name: /^対象エンドポイント 1(?!.*を削除)/ }),
    );
    fireEvent.click(
      await screen.findByRole("option", { name: "POST https://app.example.com/login" }),
    );
    fireEvent.click(within(panel).getByRole("button", { name: "スキャン記録を追加" }));

    await waitFor(() =>
      expect(scanApi.createScanRunApi).toHaveBeenCalledWith(1, {
        tool: "ffuf",
        command: "",
        note: "",
        executedAt: fromDateTimeLocal("2026-10-02T09:30"),
        endpointIds: [7],
      }),
    );
    const reopened = await screen.findByRole("complementary", { name: "ffuf" });
    expect(within(reopened).getByRole("button", { name: /クリックして選択/ })).toBeInTheDocument();
  });

  it("保存の結果は通知せずフォームに示し、続けて保存するときは保存したバージョンの version を送る", async () => {
    const successToast = vi.spyOn(toast, "success");
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([scanRun({ version: 1 })]);
    vi.mocked(scanApi.updateScanRunApi).mockImplementation(async (_id, params) =>
      scanRun({ ...params, version: params.version + 1 }),
    );
    renderAt("/domains/1/scans?scan=1");

    const panel = await screen.findByRole("complementary", { name: "nuclei" });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));
    await waitFor(() => expect(scanApi.updateScanRunApi).toHaveBeenCalledTimes(1));
    expect(await within(panel).findByText(/保存しました/)).toBeInTheDocument();
    expect(successToast).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));
    await waitFor(() => expect(scanApi.updateScanRunApi).toHaveBeenCalledTimes(2));
    expect(
      vi.mocked(scanApi.updateScanRunApi).mock.calls.map(([, params]) => params.version),
    ).toEqual([1, 2]);
  });

  it("version の競合では最新のバージョンを取り直し、その version で再送する", async () => {
    vi.mocked(scanApi.fetchScanRunsApi)
      .mockResolvedValueOnce([scanRun({ version: 1 })])
      .mockResolvedValue([scanRun({ version: 4 })]);
    vi.mocked(scanApi.updateScanRunApi)
      .mockRejectedValueOnce(new ApiError(409, {}, "他のユーザーによって更新されました。"))
      .mockResolvedValue(scanRun({ version: 5 }));
    renderAt("/domains/1/scans?scan=1");

    const panel = await screen.findByRole("complementary", { name: "nuclei" });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "他のユーザーが先に更新しました",
    );
    fireEvent.click(within(panel).getByRole("button", { name: "上書き保存" }));
    await waitFor(() =>
      expect(scanApi.updateScanRunApi).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({ version: 4 }),
      ),
    );
  });

  it("上限を超えるファイルは送らずに理由を示し、それ以外は送る", async () => {
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([scanRun({})]);
    vi.mocked(scanApi.uploadScanFileApi).mockResolvedValue({
      id: 1,
      filename: "ok.json",
      size: 2,
      contentType: "application/json",
      uploadedByUserId: 1,
      createdAt: "2026-10-01T01:00:00.000Z",
    });
    renderAt("/domains/1/scans?scan=1");

    const panel = await screen.findByRole("complementary", { name: "nuclei" });
    const ok = new File(["{}"], "ok.json", { type: "application/json" });
    const large = new File(["x"], "large.xml");
    Object.defineProperty(large, "size", { value: MAX_SCAN_FILE_SIZE + 1 });
    fireEvent.drop(within(panel).getByRole("button", { name: /クリックして選択/ }), {
      dataTransfer: { files: [large, ok] },
    });

    expect(await within(panel).findByRole("alert")).toHaveTextContent("large.xml");
    await waitFor(() => expect(scanApi.uploadScanFileApi).toHaveBeenCalledTimes(1));
    expect(scanApi.uploadScanFileApi).toHaveBeenCalledWith(1, ok);
    expect(await within(panel).findByText("1 件を添付しました")).toBeInTheDocument();
  });

  it("前後の記録へ移ってから閉じたら、今の記録のリンクへフォーカスを戻す", async () => {
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([
      scanRun({}),
      scanRun({ id: 2, tool: "zap" }),
    ]);
    loginAs(1);
    renderAt("/domains/1/scans");
    // タイトルのリンクは詳細ページを指し、パネルは行の余白で開く
    expect(await screen.findByRole("link", { name: "nuclei" })).toHaveAttribute(
      "href",
      "/domains/1/scans/1",
    );
    fireEvent.click(within(screen.getByRole("row", { name: /nuclei/ })).getByText("user1"));
    const panel = await screen.findByRole("complementary", { name: "nuclei" });
    fireEvent.click(within(panel).getByRole("button", { name: "次の項目" }));
    await screen.findByRole("complementary", { name: "zap" });

    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "zap" })).toHaveFocus();
  });

  it("記録のパネルから追加へ切り替えたら、追加のパネルとして開き直し、閉じたら追加のボタンへ戻す", async () => {
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([scanRun({})]);
    loginAs(1);
    renderAt("/domains/1/scans");
    fireEvent.click(within(await screen.findByRole("row", { name: /nuclei/ })).getByText("user1"));
    await screen.findByRole("complementary", { name: "nuclei" });
    const add = screen.getByRole("button", { name: "スキャン記録を追加" });
    add.focus();
    fireEvent.click(add);
    const panel = await screen.findByRole("complementary", { name: "スキャン記録の追加" });
    expect(within(panel).getByRole("button", { name: /^ツール/ })).toHaveFocus();

    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
    expect(add).toHaveFocus();
  });

  it("削除は作成者と管理者にだけ出す", async () => {
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([
      scanRun({ createdBy: { id: 2, username: "user2" } }),
    ]);
    loginAs(1);
    const { unmount } = renderAt("/domains/1/scans?scan=1");
    const panel = await screen.findByRole("complementary", { name: "nuclei" });
    expect(
      within(panel).queryByRole("button", { name: "スキャン記録の操作" }),
    ).not.toBeInTheDocument();
    unmount();

    loginAs(3, true);
    renderAt("/domains/1/scans?scan=1");
    await screen.findByRole("complementary", { name: "nuclei" });
    await openMenu("スキャン記録の操作");
    expect(await screen.findByRole("menuitem", { name: "削除" })).toBeInTheDocument();
  });
});

describe("スキャン記録の詳細画面", () => {
  const run = scanRun({ id: 3, tool: "nuclei" });

  it("パネルに「ページで開く」のリンクを出す", async () => {
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([run]);
    renderAt("/domains/1/scans?scan=3");
    const panel = await screen.findByRole("complementary", { name: "nuclei" });
    expect(within(panel).getByRole("link", { name: "ページで開く" })).toHaveAttribute(
      "href",
      "/domains/1/scans/3",
    );
  });

  it("1件を取得して、パネルと同じ編集欄を出す", async () => {
    vi.mocked(scanApi.fetchScanRunApi).mockResolvedValue(run);
    renderWithProviders(
      <Routes>
        <Route path="/domains/:id/scans/:scanId" element={<ScanRunDetailPage />} />
      </Routes>,
      { route: "/domains/1/scans/3" },
    );
    expect(await screen.findByRole("heading", { level: 1, name: "nuclei" })).toBeInTheDocument();
    expect(scanApi.fetchScanRunApi).toHaveBeenCalledWith(3);
    expect(screen.getByLabelText("ツール")).toHaveTextContent("nuclei");
  });

  it("削除したら、削除した記録を取り直さずに一覧へ移る", async () => {
    vi.mocked(scanApi.fetchScanRunApi).mockResolvedValue(run);
    vi.mocked(scanApi.fetchScanRunsApi).mockResolvedValue([]);
    vi.mocked(scanApi.deleteScanRunApi).mockResolvedValue({ success: true, id: 3 });
    renderWithProviders(
      <Routes>
        <Route path="/domains/:id/scans/:scanId" element={<ScanRunDetailPage />} />
        <Route path="/domains/:id/scans" element={<p>一覧</p>} />
      </Routes>,
      { route: "/domains/1/scans/3" },
    );
    await openMenu("その他の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    await answerConfirm(/削除してもよろしいですか/, "confirm");
    expect(await screen.findByText("一覧")).toBeInTheDocument();
    expect(scanApi.fetchScanRunApi).toHaveBeenCalledTimes(1);
  });

  it("削除の後、画面を離れる前に再描画しても記録を取り直さず、離れた後にキャッシュから消す", async () => {
    vi.mocked(scanApi.fetchScanRunApi).mockResolvedValue(run);
    vi.mocked(scanApi.deleteScanRunApi).mockResolvedValue({ success: true, id: 3 });
    const queryClient = createTestQueryClient();
    const { result, rerender, unmount } = renderHook(
      () => ({ query: useScanRunQuery(1, 3), deletion: useDeleteScanRunMutation(1) }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current.query.data).toEqual(run));
    await act(() => result.current.deletion.mutateAsync(3));
    rerender();
    await act(async () => {});
    expect(scanApi.fetchScanRunApi).toHaveBeenCalledTimes(1);
    unmount();
    expect(
      queryClient.getQueryCache().find({ queryKey: scanRunsKeys.detail(1, 3) }),
    ).toBeUndefined();
  });
});
