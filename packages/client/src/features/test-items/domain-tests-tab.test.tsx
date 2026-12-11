// @vitest-environment jsdom

import type { TestItemListItem, TestItemListResponse, TestMatrixResponse } from "@riskarm/shared";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type React from "react";
import { Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import { toast } from "../../shared/components/toast";
import { buildTestMatrix } from "../../test/fixtures";
import { chooseInCombobox, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as perspectiveApi from "../perspectives/api";
import * as api from "./api";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));
vi.mock("../users/api", () => ({
  fetchUserOptionsApi: vi.fn().mockResolvedValue([
    { id: 2, label: "engineer" },
    { id: 3, label: "reviewer" },
  ]),
}));
vi.mock("../endpoints/api", () => ({
  fetchEndpointOptionsApi: vi.fn().mockResolvedValue([
    { id: 1, label: "GET /a", method: "GET", origin: "", path: "/a" },
    { id: 2, label: "POST /b", method: "POST", origin: "", path: "/b" },
  ]),
}));
vi.mock("../flows/api", () => ({
  fetchFlowsApi: vi.fn().mockResolvedValue([
    {
      id: 7,
      domainId: 1,
      name: "購入",
      version: 1,
      deleted: false,
      deletedAt: null,
      createdAt: "",
      updatedAt: "",
    },
  ]),
}));
vi.mock("../perspectives/api", () => ({
  fetchPerspectiveOptionsApi: vi.fn(),
  createPerspectiveApi: vi.fn(),
}));
vi.mock("./api", () => ({
  fetchDomainTestItemsApi: vi.fn(),
  fetchTestMatrixApi: vi.fn(),
  fetchTestItemApi: vi.fn(),
  updateTestItemApi: vi.fn(),
  expandTestItemsApi: vi.fn(),
  bulkUpdateTestItemsApi: vi.fn(),
}));

const item = (fields: Partial<TestItemListItem> & Pick<TestItemListItem, "id">) =>
  ({
    domainId: 1,
    endpointId: 1,
    flowId: null,
    perspectiveId: 1,
    progress: "NOT_STARTED",
    result: "UNDETERMINED",
    assigneeUserId: null,
    version: 1,
    deleted: false,
    deletedAt: null,
    createdAt: "",
    updatedAt: "2026-09-01T00:00:00.000Z",
    domain: { id: 1, name: "対象", deleted: false },
    endpoint: { method: "GET", origin: "", path: "/a" },
    flow: null,
    perspective: { title: "XSS", category: "入力", sortOrder: 0 },
    assignee: null,
    ...fields,
  }) satisfies TestItemListItem;

const list: TestItemListResponse = {
  items: [
    item({ id: 10, progress: "WIP", result: "VULNERABLE", assigneeUserId: 2 }),
    item({
      id: 11,
      endpointId: 2,
      perspectiveId: 2,
      endpoint: { method: "POST", origin: "", path: "/b" },
      perspective: { title: "SQLi", category: "入力", sortOrder: 1 },
    }),
  ],
  total: 2,
  page: 1,
  pageSize: 50,
};

const matrix: TestMatrixResponse = buildTestMatrix({
  endpoints: [
    { id: 1, method: "GET", origin: "", path: "/a" },
    { id: 2, method: "POST", origin: "", path: "/b" },
  ],
  perspectives: [{ id: 1, title: "XSS", category: "入力", sortOrder: 0 }],
  cells: [[10, 1, 1, "WIP", "VULNERABLE", 2]],
});

function renderTab(route = "/domains/1/tests", deleted = false) {
  vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
    id: 1,
    name: "対象",
    description: "",
    url: "https://app.example.com",
    startDate: "2026-09-01",
    endDate: "2026-09-30",
    surveyItems: [],
    attributeIds: [],
    createdAt: "",
    deleted,
    deletedAt: null,
  });
  return renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route });
}

/** 送った変更をそのまま返す更新の応答 */
const echoUpdate: typeof api.updateTestItemApi = async (id, patch) => {
  const {
    domain: _d,
    endpoint: _e,
    perspective: _p,
    assignee: _a,
    ...base
  } = list.items.find((row) => row.id === id) ?? (list.items[0] as TestItemListItem);
  return { ...base, note: "", ...patch };
};

/** toast に添えた「元に戻す」のボタンを押す */
const clickToastAction = (options: unknown) => {
  const { unmount } = render((options as { action: React.ReactElement }).action);
  fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));
  unmount();
};

const lastFilters = () => vi.mocked(api.fetchDomainTestItemsApi).mock.lastCall?.slice(1);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "member", isAdmin: false },
  });
  vi.mocked(api.fetchDomainTestItemsApi).mockResolvedValue(list);
  vi.mocked(api.fetchTestMatrixApi).mockResolvedValue(matrix);
  vi.mocked(perspectiveApi.fetchPerspectiveOptionsApi).mockResolvedValue([
    {
      id: 1,
      label: "XSS",
      category: "入力",
      target: "ENDPOINT",
      appliesToMethods: [],
      attributeIds: [],
      domainId: null,
    },
    {
      id: 2,
      label: "CSRF",
      category: "セッション",
      target: "ENDPOINT",
      appliesToMethods: ["POST"],
      attributeIds: [],
      domainId: null,
    },
  ]);
});

describe("DomainTestsTab", () => {
  it("URL の条件を一覧の API に渡し、変えたら1ページ目から取り直す", async () => {
    // 担当者の id と名前の両方があるときは id だけを条件にする
    renderTab(
      "/domains/1/tests?page=2&progress=WIP&assigneeUserId=none&assignee=eng&perspective=2",
    );
    await screen.findByRole("link", { name: "XSS" });
    expect(lastFilters()).toEqual([
      expect.objectContaining({ page: 2 }),
      { progress: "WIP", assigneeUserId: "none", perspectiveId: 2 },
    ]);

    fireEvent.change(screen.getByRole("combobox", { name: "結果で検索" }), {
      target: { value: "SUSPICIOUS" },
    });
    await waitFor(() =>
      expect(lastFilters()).toEqual([
        expect.objectContaining({ page: 1 }),
        { progress: "WIP", result: "SUSPICIOUS", assigneeUserId: "none", perspectiveId: 2 },
      ]),
    );
  });

  it("診断観点のリンクは診断項目の詳細ページを指し、検索の条件を変えても作り直さない", async () => {
    renderTab("/domains/1/tests");
    const link = await screen.findByRole("link", { name: "XSS" });
    expect(link).toHaveAttribute("href", "/domains/1/tests/10");

    fireEvent.change(screen.getByRole("combobox", { name: "結果で検索" }), {
      target: { value: "SUSPICIOUS" },
    });

    await waitFor(() => expect(lastFilters()?.[1]).toEqual({ result: "SUSPICIOUS" }));
    expect(screen.getByRole("link", { name: "XSS" })).toBe(link);
  });

  it("担当者の検索欄は、候補を選ぶと id、名前を入力して確定すると名前の部分一致を条件にする", async () => {
    renderTab("/domains/1/tests");
    await screen.findByRole("link", { name: "XSS" });
    const trigger = () => screen.getByRole("button", { name: /^担当者で検索/ });

    await chooseInCombobox(trigger(), "未割当");
    await waitFor(() => expect(lastFilters()?.[1]).toEqual({ assigneeUserId: "none" }));
    await waitFor(() => expect(trigger()).toHaveAccessibleName("担当者で検索 未割当"));

    await chooseInCombobox(trigger(), "eng");
    await waitFor(() => expect(lastFilters()?.[1]).toEqual({ assignee: "eng" }));
    // URL は後から書き換わるので、新しい条件が載るまで待ってから前の条件が消えたことを確かめる
    await waitFor(() => {
      const params = new URLSearchParams(window.location.search);
      expect(params.get("assignee")).toBe("eng");
      expect(params.has("assigneeUserId")).toBe(false);
    });
  });

  it("表の中で進捗・結果・担当を変えるとすぐ反映して保存する", async () => {
    vi.mocked(api.updateTestItemApi).mockImplementation(echoUpdate);
    renderTab();
    const progress = await screen.findByRole("combobox", { name: "XSS GET /a の進捗" });

    fireEvent.change(progress, { target: { value: "COMPLETED" } });
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenCalledWith(10, { progress: "COMPLETED" }),
    );
    expect(progress).toHaveValue("COMPLETED");

    // 未割当の選択肢は検索欄と同じ "none" を持ち、null として送る
    fireEvent.change(screen.getByRole("combobox", { name: "XSS GET /a の担当者" }), {
      target: { value: "none" },
    });
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenCalledWith(10, { assigneeUserId: null }),
    );
    expect(screen.getByRole("combobox", { name: "XSS GET /a の担当者" })).toHaveValue("none");
  });

  it("行の余白を押すとパネルを開いて診断観点のリンクへフォーカスを移し、閉じたらそのリンクへ戻す。選択欄を押しても開かない", async () => {
    vi.mocked(api.fetchTestItemApi).mockReturnValue(new Promise(() => {}));
    renderTab();
    const link = await screen.findByRole("link", { name: "XSS" });
    // 一覧はキー操作の grid にせず、セルの中の操作部品は Tab で止まる
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
    expect(link).not.toHaveAttribute("tabindex");
    const progress = screen.getByRole("combobox", { name: "XSS GET /a の進捗" });
    expect(progress).not.toHaveAttribute("tabindex");

    fireEvent.click(progress);
    expect(window.location.search).not.toContain("test=");

    const row = screen.getByRole("row", { name: /XSS/ });
    fireEvent.click(within(row).getByText("2026/09/01", { exact: false }));
    const panel = await screen.findByRole("complementary");
    expect(new URLSearchParams(window.location.search).get("test")).toBe("10");
    expect(row).toHaveAttribute("aria-current", "true");
    expect(link).toHaveFocus();

    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
    expect(link).toHaveFocus();
    expect(row).not.toHaveAttribute("aria-current");
  });

  it("選んだ行の値をメニューから選んだ時点でまとめて変え、トーストから変更前の値へ戻す", async () => {
    const success = vi.spyOn(toast, "success");
    let respond: ((value: { updatedIds: number[] }) => void) | undefined;
    vi.mocked(api.bulkUpdateTestItemsApi).mockImplementation(
      () => new Promise((resolve) => (respond = resolve)),
    );
    renderTab();
    await screen.findByRole("link", { name: "XSS" });
    // 行を選ぶまでは一覧の件数を示し、操作は理由を添えて押せなくする
    const bar = screen.getByRole("group", { name: "選択した行の一括変更" });
    expect(within(bar).getByText("2件")).toBeInTheDocument();
    for (const name of ["進捗を変更", "結果を変更", "担当者を変更", "選択を解除"]) {
      expect(within(bar).getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
    }
    fireEvent.focus(within(bar).getByRole("button", { name: "結果を変更" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("行を選ぶと操作できます");

    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    expect(within(bar).getByText("2件を選択中")).toBeInTheDocument();

    await openMenu("結果を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "問題なし" }));
    await waitFor(() =>
      expect(api.bulkUpdateTestItemsApi).toHaveBeenCalledWith(1, {
        testItemIds: [10, 11],
        result: "PASSED",
      }),
    );
    // メニューを閉じるとフォーカスは起点へ戻り、応答の後に表の見出しのチェックボックスへ移る
    await waitFor(() => expect(screen.getByRole("button", { name: "結果を変更" })).toHaveFocus());
    act(() => respond?.({ updatedIds: [10, 11] }));
    await waitFor(() => expect(within(bar).getByText("2件")).toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: "XSS GET /a を選択" })).not.toBeChecked();
    // 操作は押せないまま残るので、フォーカスも起点に残す
    expect(screen.getByRole("button", { name: "結果を変更" })).toHaveFocus();

    await waitFor(() => expect(success).toHaveBeenCalled());
    const [message, options] = success.mock.lastCall ?? [];
    expect(message).toBe("2件の結果を「問題なし」にしました");
    expect(options).toMatchObject({ duration: 10_000 });

    // 変更前の値（脆弱性あり / 未判定）ごとに送る
    vi.mocked(api.bulkUpdateTestItemsApi)
      .mockReset()
      .mockResolvedValue({ updatedIds: [10, 11] });
    clickToastAction(options);
    await waitFor(() => expect(api.bulkUpdateTestItemsApi).toHaveBeenCalledTimes(2));
    expect(api.bulkUpdateTestItemsApi).toHaveBeenCalledWith(1, {
      testItemIds: [10],
      result: "VULNERABLE",
    });
    expect(api.bulkUpdateTestItemsApi).toHaveBeenCalledWith(1, {
      testItemIds: [11],
      result: "UNDETERMINED",
    });
  });

  it("元に戻すのに失敗したら通知する", async () => {
    const success = vi.spyOn(toast, "success");
    const failure = vi.spyOn(toast, "error");
    vi.mocked(api.bulkUpdateTestItemsApi).mockResolvedValue({ updatedIds: [10] });
    renderTab();
    fireEvent.click(await screen.findByRole("checkbox", { name: "XSS GET /a を選択" }));
    await openMenu("担当者を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "reviewer" }));
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(success.mock.lastCall?.[0]).toBe("1件の担当者を「reviewer」にしました");

    vi.mocked(api.bulkUpdateTestItemsApi).mockRejectedValue(new Error("通信が切れました"));
    const options = success.mock.lastCall?.[1];
    clickToastAction(options);
    await waitFor(() =>
      expect(failure).toHaveBeenCalledWith("一括変更を元に戻せませんでした", {
        description: "通信が切れました",
      }),
    );
    expect(api.bulkUpdateTestItemsApi).toHaveBeenLastCalledWith(1, {
      testItemIds: [10],
      assigneeUserId: 2,
    });
  });

  it("元に戻す要求の途中で失敗したら、戻した件数を示す", async () => {
    const success = vi.spyOn(toast, "success");
    const failure = vi.spyOn(toast, "error");
    vi.mocked(api.bulkUpdateTestItemsApi).mockResolvedValue({ updatedIds: [10, 11] });
    renderTab();
    await screen.findByRole("link", { name: "SQLi" });
    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    await openMenu("結果を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "問題なし" }));
    await waitFor(() => expect(success).toHaveBeenCalled());

    // 変更前の値ごとの 2 回の要求のうち、2 回目が失敗した
    vi.mocked(api.bulkUpdateTestItemsApi)
      .mockResolvedValueOnce({ updatedIds: [10] })
      .mockRejectedValueOnce(new Error("通信が切れました"));
    clickToastAction(success.mock.lastCall?.[1]);
    await waitFor(() =>
      expect(failure).toHaveBeenCalledWith("一括変更を元に戻せませんでした", {
        description: "2件中1件を元に戻しました。残りは元に戻せませんでした。通信が切れました",
      }),
    );
  });

  it("一括変更のトーストは次の一括変更で置き換え、一括変更した行の同じ欄を変えたら閉じる", async () => {
    const success = vi.spyOn(toast, "success");
    const dismiss = vi.spyOn(toast, "dismiss");
    vi.mocked(api.bulkUpdateTestItemsApi).mockResolvedValue({ updatedIds: [10] });
    vi.mocked(api.updateTestItemApi).mockImplementation(echoUpdate);
    renderTab();
    const checkbox = await screen.findByRole("checkbox", { name: "XSS GET /a を選択" });
    for (const [menu, option] of [
      ["結果を変更", "問題なし"],
      ["進捗を変更", "完了"],
    ] as const) {
      fireEvent.click(checkbox);
      await openMenu(menu);
      fireEvent.click(await screen.findByRole("menuitem", { name: option }));
      await waitFor(() => expect(screen.queryByText("1件を選択中")).not.toBeInTheDocument());
    }
    await waitFor(() => expect(success).toHaveBeenCalledTimes(2));
    // 古いトーストの「元に戻す」で、後の変更まで戻さない
    const [first, second] = success.mock.calls.map(([, options]) => options?.id);
    expect(first).toBeDefined();
    expect(second).toBe(first);

    // 元に戻すと、行で変えた値まで変更前の値で上書きする
    fireEvent.change(screen.getByRole("combobox", { name: "XSS GET /a の進捗" }), {
      target: { value: "BLOCKED" },
    });
    expect(dismiss).toHaveBeenCalledWith(first);
  });

  it("一括変更していない行や欄を変えても、一括変更のトーストは閉じない", async () => {
    const success = vi.spyOn(toast, "success");
    const dismiss = vi.spyOn(toast, "dismiss");
    vi.mocked(api.bulkUpdateTestItemsApi).mockResolvedValue({ updatedIds: [10] });
    vi.mocked(api.updateTestItemApi).mockImplementation(echoUpdate);
    renderTab();
    fireEvent.click(await screen.findByRole("checkbox", { name: "XSS GET /a を選択" }));
    await openMenu("結果を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "問題なし" }));
    await waitFor(() => expect(success).toHaveBeenCalled());
    const id = success.mock.lastCall?.[1]?.id;

    // 元に戻しても、これらの値は変わらない
    fireEvent.change(screen.getByRole("combobox", { name: "SQLi POST /b の結果" }), {
      target: { value: "SUSPICIOUS" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "XSS GET /a の進捗" }), {
      target: { value: "BLOCKED" },
    });
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalledTimes(2));
    expect(dismiss).not.toHaveBeenCalledWith(id);
  });

  it("Esc で選択を解除する。入力欄の中では解除しない", async () => {
    renderTab();
    const checkbox = await screen.findByRole("checkbox", { name: "XSS GET /a を選択" });
    fireEvent.click(checkbox);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "進捗で検索" }), { key: "Escape" });
    expect(screen.getByText("1件を選択中")).toBeInTheDocument();

    fireEvent.keyDown(checkbox, { key: "Escape" });
    expect(screen.queryByText("1件を選択中")).not.toBeInTheDocument();
    expect(checkbox).not.toBeChecked();
  });

  it("一括変更の応答を待つ間に変えた選択とフォーカスは、応答の後も残す", async () => {
    const success = vi.spyOn(toast, "success");
    const respond: ((value: { updatedIds: number[] }) => void)[] = [];
    vi.mocked(api.bulkUpdateTestItemsApi).mockImplementation(
      () => new Promise((resolve) => respond.push(resolve)),
    );
    renderTab();
    const xss = await screen.findByRole("checkbox", { name: "XSS GET /a を選択" });
    const sqli = screen.getByRole("checkbox", { name: "SQLi POST /b を選択" });
    const filter = screen.getByRole("combobox", { name: "進捗で検索" });
    const applyResult = async () => {
      await openMenu("結果を変更");
      fireEvent.click(await screen.findByRole("menuitem", { name: "問題なし" }));
      await waitFor(() => expect(respond).toHaveLength(success.mock.calls.length + 1));
    };

    // 行を追加で選び、検索欄へ移った
    fireEvent.click(xss);
    await applyResult();
    fireEvent.click(sqli);
    act(() => filter.focus());
    act(() => respond.at(-1)?.({ updatedIds: [10] }));
    await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
    expect(screen.getByText("2件を選択中")).toBeInTheDocument();
    expect(filter).toHaveFocus();

    // Esc で解除してから同じ行を選び直した
    await applyResult();
    // メニューの起点に戻ったフォーカスで開く、押せない理由のツールチップの Esc と区別する
    act(() => sqli.focus());
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    fireEvent.keyDown(sqli, { key: "Escape" });
    expect(screen.queryByText("2件を選択中")).not.toBeInTheDocument();
    fireEvent.click(xss);
    fireEvent.click(sqli);
    act(() => respond.at(-1)?.({ updatedIds: [10, 11] }));
    await waitFor(() => expect(success).toHaveBeenCalledTimes(2));
    expect(screen.getByText("2件を選択中")).toBeInTheDocument();
  });

  it("一括変更の応答の後は、一括変更の操作の外にあるフォーカスを表へ移さない", async () => {
    const success = vi.spyOn(toast, "success");
    let respond: ((value: { updatedIds: number[] }) => void) | undefined;
    vi.mocked(api.bulkUpdateTestItemsApi).mockImplementation(
      () => new Promise((resolve) => (respond = resolve)),
    );
    renderTab();
    fireEvent.click(await screen.findByRole("checkbox", { name: "XSS GET /a を選択" }));
    await openMenu("結果を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "問題なし" }));
    await waitFor(() => expect(respond).toBeDefined());
    // 応答を待つ間に、ページの何も無いところを押した
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    act(() => respond?.({ updatedIds: [10] }));
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(screen.queryByText("1件を選択中")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });

  it("閉じた選択欄で矢印キーを続けて押しても保存は Enter かフォーカスが外れたときの1回だけ", async () => {
    vi.mocked(api.updateTestItemApi).mockImplementation(echoUpdate);
    renderTab();
    const progress = await screen.findByRole("combobox", { name: "XSS GET /a の進捗" });

    for (const value of ["COMPLETED", "BLOCKED"]) {
      fireEvent.keyDown(progress, { key: "ArrowDown" });
      fireEvent.change(progress, { target: { value } });
    }
    expect(progress).toHaveValue("BLOCKED");
    await act(async () => {});
    expect(api.updateTestItemApi).not.toHaveBeenCalled();
    progress.focus();
    fireEvent.keyDown(progress, { key: "Enter" });
    // 確定してもフォーカスは選択欄に残る
    expect(progress).toHaveFocus();
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenCalledWith(10, { progress: "BLOCKED" }),
    );
    expect(api.updateTestItemApi).toHaveBeenCalledTimes(1);

    // Esc は変更を取り消す（外れたときにも保存しない）
    const result = screen.getByRole("combobox", { name: "XSS GET /a の結果" });
    result.focus();
    fireEvent.keyDown(result, { key: "ArrowUp" });
    fireEvent.change(result, { target: { value: "PASSED" } });
    fireEvent.keyDown(result, { key: "Escape" });
    expect(result).toHaveFocus();
    expect(result).toHaveValue("VULNERABLE");
    await act(async () => {});
    expect(api.updateTestItemApi).toHaveBeenCalledTimes(1);

    // 文字キーで選んだ値も keyup の後の Enter で1回だけ保存する（一覧は開かない）
    fireEvent.keyDown(result, { key: "s" });
    await new Promise((resolve) => setTimeout(resolve));
    fireEvent.change(result, { target: { value: "SUSPICIOUS" } });
    fireEvent.keyUp(result, { key: "s" });
    await act(async () => {});
    expect(api.updateTestItemApi).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(result, { key: "Escape" });

    // キーで一覧を開いた後（macOS の矢印など）に一覧で選んだ値はすぐ保存する
    fireEvent.keyDown(result, { key: "ArrowDown" });
    await new Promise((resolve) => setTimeout(resolve));
    fireEvent.change(result, { target: { value: "SUSPICIOUS" } });
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenLastCalledWith(10, { result: "SUSPICIOUS" }),
    );
    expect(api.updateTestItemApi).toHaveBeenCalledTimes(2);
  });

  it("選択欄で変えた行が取り直しで一覧から外れたら、次の行の診断観点のリンクへフォーカスを移す", async () => {
    vi.mocked(api.updateTestItemApi).mockImplementation(echoUpdate);
    const { queryClient } = renderTab("/domains/1/tests?result=VULNERABLE");
    const result = await screen.findByRole("combobox", { name: "XSS GET /a の結果" });
    act(() => result.focus());
    fireEvent.change(result, { target: { value: "PASSED" } });
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalled());

    // 後の取り直しでは、条件から外れた XSS が返らない
    vi.mocked(api.fetchDomainTestItemsApi).mockResolvedValue({
      ...list,
      items: [list.items[1] as TestItemListItem],
      total: 1,
    });
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(result).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("link", { name: "SQLi" })).toHaveFocus());
    expect(screen.getByRole("status")).toHaveTextContent("項目が一覧から外れたため");
  });

  it("選択欄で変えた行が外れて一覧が空になったら、検索欄へフォーカスを移して伝える", async () => {
    vi.mocked(api.updateTestItemApi).mockImplementation(echoUpdate);
    const { queryClient } = renderTab("/domains/1/tests?result=VULNERABLE");
    const result = await screen.findByRole("combobox", { name: "XSS GET /a の結果" });
    act(() => result.focus());
    fireEvent.change(result, { target: { value: "PASSED" } });
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalled());

    vi.mocked(api.fetchDomainTestItemsApi).mockResolvedValue({ ...list, items: [], total: 0 });
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(result).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-column-filter"));
    expect(screen.getByRole("status")).toHaveTextContent("条件に一致する診断項目がなくなりました");
  });

  it("行が外れて範囲外のページになったら、移った先のページの最後の行へフォーカスを移し、一覧が空になったとは伝えない", async () => {
    vi.mocked(api.updateTestItemApi).mockImplementation(echoUpdate);
    vi.mocked(api.fetchDomainTestItemsApi).mockResolvedValue({ ...list, page: 2, total: 52 });
    const { queryClient } = renderTab("/domains/1/tests?page=2");
    const result = await screen.findByRole("combobox", { name: "XSS GET /a の結果" });
    act(() => result.focus());
    fireEvent.change(result, { target: { value: "PASSED" } });
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalled());

    const announcements: string[] = [];
    const status = screen.getByRole("status");
    const observer = new MutationObserver(() => announcements.push(status.textContent ?? ""));
    observer.observe(status, { childList: true, subtree: true, characterData: true });
    const focusedFilters: Element[] = [];
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches("[data-column-filter]")) {
        focusedFilters.push(event.target);
      }
    };
    document.addEventListener("focusin", onFocusIn);
    // ほかのユーザーが項目を削除し、2 ページ目が無くなった。外れた行は前のページの末尾の続きにあたる
    const firstPageItem = item({
      id: 12,
      perspective: { title: "CSRF", category: "セッション", sortOrder: 2 },
    });
    vi.mocked(api.fetchDomainTestItemsApi).mockImplementation(async (_domainId, params) =>
      params.page > 1
        ? { ...list, items: [], total: 50, page: params.page }
        : {
            ...list,
            items: [firstPageItem, list.items[1] as TestItemListItem],
            total: 50,
            page: 1,
          },
    );
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.getByRole("link", { name: "SQLi" })).toHaveFocus());
    observer.disconnect();
    document.removeEventListener("focusin", onFocusIn);
    expect(status).toHaveTextContent("項目が一覧から外れたため");
    expect(announcements.join("\n")).not.toContain("なくなりました");
    expect(focusedFilters).toEqual([]);
  });

  it("選択欄から離れた後に行が一覧から外れても、フォーカスを動かさない", async () => {
    const { queryClient } = renderTab();
    const result = await screen.findByRole("combobox", { name: "XSS GET /a の結果" });
    act(() => result.focus());
    act(() => result.blur());

    vi.mocked(api.fetchDomainTestItemsApi).mockResolvedValue({
      ...list,
      items: [list.items[1] as TestItemListItem],
      total: 1,
    });
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(result).not.toBeInTheDocument());
    expect(document.activeElement).toBe(document.body);
  });

  it("一括変更で変更されなかった項目があれば件数を示し、一覧から外れた行は送らない", async () => {
    const success = vi.spyOn(toast, "success");
    vi.mocked(api.bulkUpdateTestItemsApi).mockResolvedValue({ updatedIds: [10] });
    const { queryClient } = renderTab();
    await screen.findByRole("link", { name: "SQLi" });
    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    expect(screen.getByText("2件を選択中")).toBeInTheDocument();

    // 同じ条件で取り直したら SQLi が一覧から外れた
    vi.mocked(api.fetchDomainTestItemsApi).mockResolvedValue({
      ...list,
      items: [list.items[0] as TestItemListItem],
      total: 1,
    });
    await queryClient.invalidateQueries();
    await screen.findByText("1件を選択中");
    await openMenu("担当者を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "未割当" }));
    await waitFor(() =>
      expect(api.bulkUpdateTestItemsApi).toHaveBeenCalledWith(1, {
        testItemIds: [10],
        assigneeUserId: null,
      }),
    );
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(success.mock.lastCall?.[0]).toBe("1件の担当者を「未割当」にしました");

    // 選んだ件数より少なければ両方の件数を示し、変更した行が無ければ元に戻す操作を出さない
    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    vi.mocked(api.bulkUpdateTestItemsApi).mockResolvedValue({ updatedIds: [] });
    await openMenu("進捗を変更");
    fireEvent.click(await screen.findByRole("menuitem", { name: "完了" }));
    await waitFor(() => expect(success).toHaveBeenCalledTimes(2));
    expect(success.mock.lastCall?.[0]).toMatch(/^1件中0件の進捗を「完了」にしました/);
    expect(success.mock.lastCall?.[1]?.action).toBeUndefined();
  });

  it("検索の条件を変えると選択を空にする", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("checkbox", { name: "XSS GET /a を選択" }));
    expect(screen.getByText("1件を選択中")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "進捗で検索" }), {
      target: { value: "WIP" },
    });
    await waitFor(() => expect(screen.queryByText("1件を選択中")).not.toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: "XSS GET /a を選択" })).not.toBeChecked();
  });

  it("診断項目の作成では作成済みと対象メソッド外を除いた件数を示し、結果の内訳を表示する", async () => {
    vi.mocked(api.expandTestItemsApi).mockResolvedValue({
      created: [[12, 2, 1, "NOT_STARTED", "UNDETERMINED", null]],
      skipped: [
        { endpointId: 1, perspectiveId: 1, reason: "exists" },
        { endpointId: 1, perspectiveId: 2, reason: "method" },
        { endpointId: 2, perspectiveId: 2, reason: "deleted" },
      ],
    });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "診断項目を作成" }));
    const dialog = await screen.findByRole("dialog", { name: "診断項目の作成" });

    fireEvent.click(
      await within(dialog).findByRole("checkbox", { name: "すべてのエンドポイント" }),
    );
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "すべての診断観点" }));
    // XSS は GET /a に作成済み、CSRF は POST だけが対象
    expect(within(dialog).getByText("作成済み 1件")).toBeInTheDocument();
    expect(within(dialog).getByText("対象メソッド外 1件")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "2件を作成" }));
    await waitFor(() =>
      expect(api.expandTestItemsApi).toHaveBeenCalledWith(1, {
        endpointIds: [1, 2],
        perspectiveIds: [1, 2],
      }),
    );
    expect(await within(dialog).findByText("1件を作成しました。")).toBeInTheDocument();
    expect(within(dialog).getByText("作成済み 1件")).toBeInTheDocument();
    expect(within(dialog).getByText("削除済み 1件")).toBeInTheDocument();
    expect(within(dialog).getByText("対象メソッド外 1件")).toBeInTheDocument();
  });

  it("遷移フローのタブでは遷移フロー対象の診断観点だけを選び、flowIds で作成する", async () => {
    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
      ...matrix,
      flows: [{ id: 7, name: "購入" }],
    });
    vi.mocked(perspectiveApi.fetchPerspectiveOptionsApi).mockResolvedValue([
      {
        id: 1,
        label: "XSS",
        category: "入力",
        target: "ENDPOINT",
        appliesToMethods: [],
        attributeIds: [],
        domainId: null,
      },
      {
        id: 3,
        label: "手順飛ばし",
        category: "業務",
        target: "FLOW",
        appliesToMethods: [],
        attributeIds: [],
        domainId: null,
      },
    ]);
    vi.mocked(api.expandTestItemsApi).mockResolvedValue({
      created: [[30, 7, 3, "NOT_STARTED", "UNDETERMINED", null]],
      skipped: [],
    });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "診断項目を作成" }));
    const dialog = await screen.findByRole("dialog", { name: "診断項目の作成" });
    fireEvent.mouseDown(await within(dialog).findByRole("tab", { name: "遷移フロー" }));
    const flowPanel = await within(dialog).findByRole("tabpanel", { name: "遷移フロー" });
    fireEvent.click(within(flowPanel).getByRole("checkbox", { name: "購入" }));
    expect(within(flowPanel).queryByRole("checkbox", { name: /^XSS/ })).not.toBeInTheDocument();
    fireEvent.click(within(flowPanel).getByRole("checkbox", { name: /^手順飛ばし/ }));
    expect(within(dialog).queryByText(/^対象メソッド外/)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "1件を作成" }));
    await waitFor(() =>
      expect(api.expandTestItemsApi).toHaveBeenCalledWith(1, {
        flowIds: [7],
        perspectiveIds: [3],
      }),
    );
  });

  it("一覧の対象の列は遷移フローの名前を示し、検索欄で遷移フローを選ぶと flowId で取り直す", async () => {
    vi.mocked(api.fetchDomainTestItemsApi).mockResolvedValue({
      ...list,
      items: [
        ...list.items,
        item({
          id: 12,
          endpointId: null,
          flowId: 7,
          endpoint: null,
          flow: { name: "購入" },
          perspective: { title: "手順飛ばし", category: "業務", sortOrder: 2 },
        }),
      ],
      total: 3,
    });
    renderTab();
    expect(
      await screen.findByRole("checkbox", { name: "手順飛ばし 購入 を選択" }),
    ).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: "対象で検索" });
    await within(select).findByRole("option", { name: "購入" });
    fireEvent.change(select, { target: { value: "flow:7" } });
    await waitFor(() => expect(lastFilters()?.[1]).toEqual({ flowId: 7 }));
    expect(window.location.search).toContain("flow=7");
  });

  it("URL にエンドポイントと遷移フローの両方があるときは、検索欄と同じくエンドポイントだけを条件にする", async () => {
    renderTab("/domains/1/tests?endpoint=2&flow=7");
    await waitFor(() => expect(lastFilters()?.[1]).toEqual({ endpointId: 2 }));
  });

  it("作成に失敗したら取り直し、削除されたものを選択から外して送る", async () => {
    vi.mocked(api.expandTestItemsApi).mockRejectedValueOnce(new Error("400"));
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "診断項目を作成" }));
    const dialog = await screen.findByRole("dialog", { name: "診断項目の作成" });
    fireEvent.click(
      await within(dialog).findByRole("checkbox", { name: "すべてのエンドポイント" }),
    );
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "すべての診断観点" }));

    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
      ...matrix,
      endpoints: [matrix.endpoints[1]],
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "2件を作成" }));
    // POST /b × XSS と POST /b × CSRF だけが残る
    const retry = await within(dialog).findByRole("button", { name: "2件を作成" });
    await waitFor(() => expect(within(dialog).getByText(/^作成済み 0件$/)).toBeInTheDocument());
    vi.mocked(api.expandTestItemsApi).mockResolvedValue({ created: [], skipped: [] });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(api.expandTestItemsApi).toHaveBeenLastCalledWith(1, {
        endpointIds: [2],
        perspectiveIds: [1, 2],
      }),
    );
  });

  it("作成のダイアログで診断観点を既定ではこのドメイン固有として作成し、選んだ状態にする。題名が空の間は作成のボタンを押せない", async () => {
    vi.mocked(perspectiveApi.createPerspectiveApi).mockResolvedValue({
      id: 5,
      title: "IDOR",
      category: "",
      description: "",
      procedure: "",
      remediation: "",
      references: [],
      target: "ENDPOINT",
      appliesToMethods: [],
      attributeIds: [],
      domain: { id: 1, name: "example", deleted: false },
      defaultTemplateId: null,
      sortOrder: 0,
      deleted: false,
      deletedAt: null,
      createdAt: "",
      updatedAt: "",
    });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "診断項目を作成" }));
    const dialog = await screen.findByRole("dialog", { name: "診断項目の作成" });
    const textbox = await within(dialog).findByRole("textbox", { name: "新しい診断観点" });
    expect(within(dialog).getByRole("button", { name: "診断観点を作成" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    fireEvent.change(textbox, {
      target: { value: " IDOR " },
    });
    // 取り直しの応答を待たずに、作成した診断観点を選べる
    vi.mocked(perspectiveApi.fetchPerspectiveOptionsApi).mockReturnValue(new Promise(() => {}));
    fireEvent.click(within(dialog).getByRole("button", { name: "診断観点を作成" }));

    await waitFor(() =>
      expect(perspectiveApi.createPerspectiveApi).toHaveBeenCalledWith(
        expect.objectContaining({ title: "IDOR", appliesToMethods: [], domainId: 1 }),
      ),
    );
    expect(await within(dialog).findByRole("checkbox", { name: /^IDOR/ })).toBeChecked();
  });

  it("作成のダイアログでエンドポイントの読み込みが終わると、検索欄へフォーカスを移す", async () => {
    const { promise, resolve } = Promise.withResolvers<TestMatrixResponse>();
    vi.mocked(api.fetchTestMatrixApi).mockReturnValue(promise);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "診断項目を作成" }));
    const dialog = await screen.findByRole("dialog", { name: "診断項目の作成" });

    await act(async () => resolve(matrix));
    await waitFor(() =>
      expect(within(dialog).getByRole("searchbox", { name: "エンドポイントを検索" })).toHaveFocus(),
    );
  });

  it("作成のダイアログで読み込みの間に別の欄へフォーカスを移すと、読み込みの後もその欄に残す", async () => {
    const { promise, resolve } = Promise.withResolvers<TestMatrixResponse>();
    vi.mocked(api.fetchTestMatrixApi).mockReturnValue(promise);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "診断項目を作成" }));
    const dialog = await screen.findByRole("dialog", { name: "診断項目の作成" });
    const textbox = await within(dialog).findByRole("textbox", { name: "新しい診断観点" });
    act(() => textbox.focus());

    await act(async () => resolve(matrix));
    await within(dialog).findByRole("checkbox", { name: "すべてのエンドポイント" });
    expect(textbox).toHaveFocus();
  });

  it("作成のダイアログで診断観点を作成している間は診断項目の作成を送らない", async () => {
    vi.mocked(perspectiveApi.createPerspectiveApi).mockReturnValue(new Promise(() => {}));
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "診断項目を作成" }));
    const dialog = await screen.findByRole("dialog", { name: "診断項目の作成" });
    fireEvent.click(
      await within(dialog).findByRole("checkbox", { name: "すべてのエンドポイント" }),
    );
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "すべての診断観点" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "新しい診断観点" }), {
      target: { value: "IDOR" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "診断観点を作成" }));
    await waitFor(() => expect(perspectiveApi.createPerspectiveApi).toHaveBeenCalled());

    fireEvent.click(within(dialog).getByRole("button", { name: "2件を作成" }));
    expect(api.expandTestItemsApi).not.toHaveBeenCalled();
  });

  it("削除済みのドメインでは値を表示するだけで、作成と選択をさせない", async () => {
    renderTab("/domains/1/tests", true);
    await screen.findByRole("link", { name: "XSS" });
    expect(screen.queryByRole("combobox", { name: "XSS GET /a の進捗" })).not.toBeInTheDocument();
    // 見出しの下の検索欄にも同じ文字の選択肢があるので、行の中で探す
    const row = screen.getByRole("row", { name: /XSS/ });
    expect(within(row).getByText("診断中")).toBeInTheDocument();
    expect(within(row).getByText("engineer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "診断項目を作成" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "選択した行の一括変更" })).not.toBeInTheDocument();
  });
});
