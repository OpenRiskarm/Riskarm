// @vitest-environment jsdom

import { EditorView } from "@codemirror/view";
import type { TestItemDetailResponse, TestMatrixResponse } from "@riskarm/shared";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import { ApiError } from "../../shared/api/client";
import { toast } from "../../shared/components/toast";
import { buildTestMatrix } from "../../test/fixtures";
import { chooseInCombobox, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as api from "./api";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));
vi.mock("../users/api", () => ({
  fetchUserOptionsApi: vi.fn().mockResolvedValue([{ id: 2, label: "engineer" }]),
}));
// 矢印キーでの移動で描き直したセルを数える
const cellSwatchRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../shared/components/test-status", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../shared/components/test-status")>();
  return {
    ...actual,
    ResultSwatch: (props: Parameters<typeof actual.ResultSwatch>[0]) => {
      if (props.size === "cell") cellSwatchRenders.count++;
      return actual.ResultSwatch(props);
    },
  };
});
vi.mock("./api", () => ({
  fetchTestMatrixApi: vi.fn(),
  fetchTestItemApi: vi.fn(),
  updateTestItemApi: vi.fn(),
}));

const matrix: TestMatrixResponse = buildTestMatrix({
  endpoints: [
    { id: 1, method: "GET", origin: "", path: "/a" },
    { id: 2, method: "POST", origin: "", path: "/b" },
  ],
  perspectives: [
    { id: 1, title: "XSS", category: "入力", sortOrder: 0 },
    { id: 2, title: "SQLi", category: "入力", sortOrder: 1 },
  ],
  cells: [
    [10, 1, 1, "WIP", "VULNERABLE", 2],
    [11, 2, 2, "NOT_STARTED", "UNDETERMINED", null],
  ],
});

const detail: TestItemDetailResponse = {
  id: 10,
  domainId: 1,
  endpointId: 1,
  flowId: null,
  perspectiveId: 1,
  progress: "WIP",
  result: "VULNERABLE",
  assigneeUserId: 2,
  note: "初期メモ",
  version: 1,
  deleted: false,
  deletedAt: null,
  createdAt: "",
  updatedAt: "",
  domain: { id: 1, name: "対象", deleted: false },
  endpoint: { id: 1, method: "GET", origin: "", path: "/a", deleted: false },
  flow: null,
  perspective: {
    id: 1,
    title: "XSS",
    category: "入力",
    description: "",
    procedure: "",
    remediation: "",
    references: [],
    defaultTemplateId: 7,
    deleted: false,
  },
  assignee: { id: 2, username: "engineer" },
  relatedFindings: [],
};

function renderOverview(route = "/domains/1", deleted = false) {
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

const XSS_A = "XSS GET /a: 結果 脆弱性あり、進捗 診断中、担当者 engineer";
const NOTE_DRAFT_KEY = "riskarm:draft:v3:1:test-item-note:10";

/** パネルのメモ欄（CodeMirror）の末尾に入力する */
async function typeNote(panel: HTMLElement, text: string) {
  await waitFor(() => expect(panel.querySelector(".cm-editor")).not.toBeNull());
  const view = EditorView.findFromDOM(panel.querySelector(".cm-editor") as HTMLElement);
  if (!view) throw new Error("メモ欄が描画されていない");
  act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: text } }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem(NOTE_DRAFT_KEY);
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "member", isAdmin: false },
  });
  vi.mocked(api.fetchTestMatrixApi).mockResolvedValue(matrix);
  vi.mocked(api.fetchTestItemApi).mockResolvedValue(detail);
});

describe("TestMatrix", () => {
  it("セルの名前で結果・進捗・担当を示し、条件を選ぶと一致するセルの無い行と列を隠す", async () => {
    renderOverview();
    expect(await screen.findByRole("gridcell", { name: XSS_A })).toBeInTheDocument();
    expect(screen.getByRole("gridcell", { name: "SQLi GET /a: 項目なし" })).toBeInTheDocument();
    expect(screen.getAllByRole("gridcell")).toHaveLength(4);

    fireEvent.change(screen.getByRole("combobox", { name: "結果" }), {
      target: { value: "VULNERABLE" },
    });
    await waitFor(() => expect(screen.getAllByRole("gridcell")).toHaveLength(1));
    expect(screen.getByRole("gridcell", { name: XSS_A })).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toContain("result=VULNERABLE"));

    await chooseInCombobox(screen.getByRole("button", { name: /^担当者/ }), "未割当");
    await waitFor(() => expect(window.location.search).toContain("assigneeUserId=none"));
    expect(await screen.findByText("条件に一致する診断項目はありません。")).toBeInTheDocument();
    // 条件は変えられるよう残し、表のための並べ替え・凡例・キー操作は出さない
    expect(screen.getByRole("combobox", { name: "結果" })).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "並び順" })).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "凡例" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "すべてのキー操作" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "条件を解除" }));
    await waitFor(() => expect(screen.getAllByRole("gridcell")).toHaveLength(4));
  });

  it("エンドポイントが無いときは、ツールバー・凡例・キー操作を出さない", async () => {
    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({ ...matrix, endpoints: [], cells: [] });
    renderOverview();
    expect(await screen.findByText("エンドポイントはまだありません。")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "凡例" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "すべてのキー操作" })).not.toBeInTheDocument();
  });

  it("セルには結果か進捗の選んだ方だけを示し、選択を URL に持ち、凡例も表示中の側だけにする", async () => {
    renderOverview();
    await screen.findByRole("gridcell", { name: XSS_A });
    const legend = screen.getByRole("list", { name: "凡例" });
    expect(screen.getByRole("radio", { name: "結果" })).toHaveAttribute("aria-checked", "true");
    expect(legend).toHaveTextContent("脆弱性あり");
    expect(legend).not.toHaveTextContent("診断中");
    const cell = screen.getByRole("gridcell", { name: XSS_A });
    expect(cell.querySelector("[data-cell-value]")).toHaveAttribute(
      "data-cell-value",
      "VULNERABLE",
    );

    fireEvent.click(screen.getByRole("radio", { name: "進捗" }));
    await waitFor(() => expect(window.location.search).toContain("show=progress"));
    expect(legend).toHaveTextContent("診断中");
    expect(legend).not.toHaveTextContent("脆弱性あり");
    expect(cell.querySelector("[data-cell-value]")).toHaveAttribute("data-cell-value", "WIP");
    // 読み上げ名は表示の切替によらず進捗と結果の両方を含める
    expect(cell).toHaveAccessibleName(XSS_A);
  });

  it("結果の重い順に行を並べ、並べた後に値を変えても行を動かさない", async () => {
    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
      ...matrix,
      cells: [
        [10, 1, 1, "WIP", "PASSED", 2],
        [11, 2, 2, "WIP", "SUSPICIOUS", null],
      ],
    });
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview();
    const rowOrder = () => screen.getAllByRole("rowheader").map((th) => th.textContent);
    await screen.findAllByRole("gridcell");
    expect(rowOrder()).toEqual(["GET /a", "POST /b"]);

    fireEvent.change(screen.getByRole("combobox", { name: "並び順" }), {
      target: { value: "result" },
    });
    expect(rowOrder()).toEqual(["POST /b", "GET /a"]);

    // 数字キーで続けて変えられるよう、値を変えても行は動かさず、並べ直すボタンを押せるようにする
    const resort = screen.getByRole("button", { name: "並べ直す" });
    expect(resort).toHaveAttribute("aria-disabled", "true");
    const cell = screen.getByRole("gridcell", { name: /^SQLi POST \/b: 結果 要確認/ });
    cell.focus();
    fireEvent.keyDown(cell, { key: "2", code: "Digit2" });
    expect(
      await screen.findByRole("gridcell", { name: /^SQLi POST \/b: 結果 問題なし/ }),
    ).toBeInTheDocument();
    expect(rowOrder()).toEqual(["POST /b", "GET /a"]);
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    expect(resort).not.toHaveAttribute("aria-disabled");
    resort.focus();
    fireEvent.click(resort);
    expect(rowOrder()).toEqual(["GET /a", "POST /b"]);
    expect(resort).toHaveAttribute("aria-disabled", "true");
    // 最後にいたセル（行が動いても同じ項目）へフォーカスを戻す
    expect(document.activeElement).toHaveAccessibleName(/^SQLi POST \/b: 結果 問題なし/);
    // 行が動いた後に、そのセルまでスクロールする
    await waitFor(() => expect(scroll.mock.contexts).toContain(document.activeElement));
  });

  it("条件を変えると並べ直し、隠れた行の位置だけが違うときは並べ直すボタンを押せないままにする", async () => {
    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
      ...matrix,
      endpoints: [
        { id: 1, method: "GET", origin: "", path: "/a" },
        { id: 2, method: "GET", origin: "", path: "/b" },
        { id: 3, method: "GET", origin: "", path: "/c" },
      ],
      cells: [
        [10, 1, 1, "WIP", "PASSED", null],
        [11, 2, 1, "COMPLETED", "VULNERABLE", null],
        [12, 3, 1, "COMPLETED", "PASSED", null],
      ],
    });
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview();
    const rowOrder = () => screen.getAllByRole("rowheader").map((th) => th.textContent);
    await screen.findAllByRole("gridcell");
    fireEvent.change(screen.getByRole("combobox", { name: "並び順" }), {
      target: { value: "result" },
    });
    expect(rowOrder()).toEqual(["GET /b", "GET /a", "GET /c"]);

    fireEvent.change(screen.getByRole("combobox", { name: "進捗" }), {
      target: { value: "COMPLETED" },
    });
    await waitFor(() => expect(rowOrder()).toEqual(["GET /b", "GET /c"]));

    fireEvent.keyDown(screen.getByRole("gridcell", { name: /^XSS GET \/b: 結果 脆弱性あり/ }), {
      key: "2",
      code: "Digit2",
    });
    expect(
      await screen.findByRole("gridcell", { name: /^XSS GET \/b: 結果 問題なし/ }),
    ).toBeInTheDocument();
    expect(rowOrder()).toEqual(["GET /b", "GET /c"]);
    expect(screen.getByRole("button", { name: "並べ直す" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    // 値の変更で行が隠れても、表示している行の順が合っていれば並べ直すボタンは押せないままにする
    fireEvent.change(screen.getByRole("combobox", { name: "進捗" }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "結果" }), {
      target: { value: "PASSED" },
    });
    await waitFor(() => expect(rowOrder()).toEqual(["GET /a", "GET /b", "GET /c"]));
    fireEvent.keyDown(screen.getByRole("gridcell", { name: /^XSS GET \/a: 結果 問題なし/ }), {
      key: "4",
      code: "Digit4",
    });
    await waitFor(() => expect(rowOrder()).toEqual(["GET /b", "GET /c"]));
    expect(screen.getByRole("button", { name: "並べ直す" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("矢印キーでの移動では、Tab で入る位置が変わった 2 つのセルだけを描き直す", async () => {
    const ids = [1, 2, 3];
    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
      ...matrix,
      endpoints: ids.map((id) => ({ id, method: "GET", origin: "", path: `/${id}` })),
      perspectives: ids.map((id) => ({ id, title: `P${id}`, category: "入力", sortOrder: id })),
      cells: ids.flatMap((endpointId) =>
        ids.map((perspectiveId): TestMatrixResponse["cells"][number] => [
          endpointId * 10 + perspectiveId,
          endpointId,
          perspectiveId,
          "WIP",
          "VULNERABLE",
          null,
        ]),
      ),
    });
    renderOverview();
    const first = await screen.findByRole("gridcell", { name: /^P1 GET \/1:/ });
    act(() => first.focus());

    cellSwatchRenders.count = 0;
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(screen.getByRole("gridcell", { name: /^P2 GET \/1:/ })).toHaveFocus();
    expect(cellSwatchRenders.count).toBe(2);
  });

  it("セルの Enter で ?test=ID のパネルを開き、選んだ値をすぐセルへ反映する", async () => {
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview();
    fireEvent.keyDown(await screen.findByRole("gridcell", { name: XSS_A }), { key: "Enter" });

    const panel = await screen.findByRole("complementary", { name: "XSS" });
    await waitFor(() => expect(window.location.search).toContain("test=10"));
    expect(within(panel).getByRole("link", { name: "ページで開く" })).toHaveAttribute(
      "href",
      "/domains/1/tests/10",
    );
    // 脆弱性ありなら、診断観点の既定テンプレートとこの診断項目の紐づけで Finding を作成できる
    expect(within(panel).getByRole("link", { name: "Findingを作成" })).toHaveAttribute(
      "href",
      "/domains/1/findings/add?testItemId=10&templateId=7",
    );

    fireEvent.click(within(panel).getByRole("radio", { name: "完了" }));
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenCalledWith(10, { progress: "COMPLETED" }),
    );
    expect(
      await screen.findByRole("gridcell", {
        name: "XSS GET /a: 結果 脆弱性あり、進捗 完了、担当者 engineer",
      }),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("radio", { name: "完了" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("数字キーで結果、Shift と数字キーで進捗を設定する", async () => {
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview();
    const cell = await screen.findByRole("gridcell", { name: XSS_A });

    fireEvent.keyDown(cell, { key: "2", code: "Digit2" });
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenLastCalledWith(10, { result: "PASSED" }),
    );
    fireEvent.keyDown(cell, { key: "#", code: "Digit3", shiftKey: true });
    // 同じドメインの更新は1件ずつ送るので、2件目は先の応答を待つ
    expect(
      await screen.findByRole("gridcell", {
        name: "XSS GET /a: 結果 問題なし、進捗 完了、担当者 engineer",
      }),
    ).toBeInTheDocument();
  });

  it("削除済みのドメインでは数字キーでもパネルでも値を変えさせない", async () => {
    renderOverview("/domains/1?test=10", true);
    const panel = await screen.findByRole("complementary", { name: "XSS" });
    expect(within(panel).getByRole("radio", { name: "完了" })).toBeDisabled();
    expect(within(panel).queryByRole("link", { name: "Findingを作成" })).not.toBeInTheDocument();
    expect(
      within(panel).getByRole("button", { name: "Findingを作成" }),
    ).toHaveAccessibleDescription("削除されているため作成できません");

    fireEvent.keyDown(screen.getByRole("gridcell", { name: XSS_A }), {
      key: "2",
      code: "Digit2",
    });
    expect(api.updateTestItemApi).not.toHaveBeenCalled();
  });

  it("メモの競合では入力を残し、取り直したバージョンで上書き保存できる", async () => {
    vi.mocked(api.updateTestItemApi)
      .mockRejectedValueOnce(new ApiError(409, { error: "競合" }, "競合"))
      .mockResolvedValueOnce({ ...detail, version: 3 });
    vi.mocked(api.fetchTestItemApi)
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({ ...detail, note: "他の人のメモ", version: 2 });
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });

    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent("入力はそのままです");
    expect(api.updateTestItemApi).toHaveBeenCalledWith(10, { note: "初期メモ", version: 1 });

    fireEvent.click(within(panel).getByRole("button", { name: "上書き保存" }));
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenLastCalledWith(10, { note: "初期メモ", version: 2 }),
    );
  });

  it("競合のあとに最新の内容を読み込んだら、前に保存した時刻を出さない", async () => {
    vi.mocked(api.updateTestItemApi)
      .mockResolvedValueOnce({ ...detail, version: 2 })
      .mockRejectedValueOnce(new ApiError(409, { error: "競合" }, "競合"));
    vi.mocked(api.fetchTestItemApi)
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({ ...detail, note: "他の人のメモ", version: 3 });
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });

    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    expect(await within(panel).findByText(/保存しました/)).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    fireEvent.click(await within(panel).findByRole("button", { name: "最新の内容を読み込む" }));

    await waitFor(() =>
      expect(within(panel).queryByRole("button", { name: "上書き保存" })).not.toBeInTheDocument(),
    );
    expect(within(panel).queryByText(/保存しました/)).not.toBeInTheDocument();
  });

  it("保存の後に他のユーザーのメモへ置き換わったら、前に保存した時刻を出さない", async () => {
    vi.mocked(api.updateTestItemApi).mockResolvedValueOnce({ ...detail, version: 2 });
    vi.mocked(api.fetchTestItemApi)
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({ ...detail, note: "他の人のメモ", version: 3 });
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });

    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    expect((await within(panel).findAllByText("他の人のメモ")).length).toBeGreaterThan(0);
    expect(within(panel).queryByText(/保存しました/)).not.toBeInTheDocument();
  });

  it("古いバージョンのメモの下書きを復元して保存すると、下書きのバージョンで送って競合を検出できるようにする", async () => {
    localStorage.setItem(
      NOTE_DRAFT_KEY,
      JSON.stringify({
        savedAt: "2026-09-24T01:00:00.000Z",
        baseVersion: 1,
        values: { note: "古い下書き", version: 1 },
      }),
    );
    vi.mocked(api.fetchTestItemApi).mockResolvedValue({ ...detail, version: 2 });
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });

    const banner = await within(panel).findByRole("region", { name: "未保存の下書き" });
    fireEvent.click(within(banner).getByRole("button", { name: "復元" }));
    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenCalledWith(10, { note: "古い下書き", version: 1 }),
    );
  });

  it("メモの保存中は、メモ欄と保存ボタンを入力不可にする", async () => {
    vi.mocked(api.updateTestItemApi).mockReturnValueOnce(new Promise(() => {}));
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });
    const note = await within(panel).findByRole("textbox", { name: "メモ" });
    const save = within(panel).getByRole("button", { name: "メモを保存" });
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(note).toHaveAttribute("contenteditable", "false"));
    // 押せないのは pending の間だけで、フォーカスは送信ボタンに残す
    // （ブラウザは disabled にしたボタンからフォーカスを外すので、ボタンは disabled にしない）
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save).not.toBeDisabled();
    expect(save).toHaveFocus();
  });

  it("保存の応答の前にパネルを閉じても、保存できたメモを下書きに残さない", async () => {
    const saving = deferred<Awaited<ReturnType<typeof api.updateTestItemApi>>>();
    vi.mocked(api.updateTestItemApi).mockReturnValueOnce(saving.promise);
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });

    await typeNote(panel, "追記");
    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalledTimes(1));
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(panel).not.toBeInTheDocument());
    // 閉じたときに書きかけとして保存した下書きを、保存の成功で消す
    await act(async () => saving.resolve({ ...detail, note: "初期メモ追記", version: 2 }));
    await waitFor(() => expect(localStorage.getItem(NOTE_DRAFT_KEY)).toBeNull());
  });

  it("?test に正の整数以外を渡してもパネルを開かない", async () => {
    renderOverview("/domains/1?test=0");
    await screen.findByRole("gridcell", { name: XSS_A });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(api.fetchTestItemApi).not.toHaveBeenCalled();
  });

  it("他のドメインの項目はパネルで編集させない", async () => {
    vi.mocked(api.fetchTestItemApi).mockResolvedValue({ ...detail, domainId: 2 });
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "診断項目" });
    expect(await within(panel).findByText("診断項目が見つかりません。")).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "メモを保存" })).not.toBeInTheDocument();
  });

  it("数字キーでの変更を読み上げ、項目の無いセルではその旨を知らせる", async () => {
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview();
    fireEvent.keyDown(await screen.findByRole("gridcell", { name: XSS_A }), {
      key: "2",
      code: "Digit2",
    });
    expect(screen.getByRole("status")).toHaveTextContent("結果を「問題なし」にしました");
    fireEvent.keyDown(screen.getByRole("gridcell", { name: "SQLi GET /a: 項目なし" }), {
      key: "2",
      code: "Digit2",
    });
    expect(screen.getByRole("status")).toHaveTextContent("このセルには項目がありません");
  });

  it("条件を選んだ状態で値を変えてセルが消えたら同じ項目を追わずに隣へ移り、空になれば解除へ移す", async () => {
    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
      ...matrix,
      cells: [
        [10, 1, 1, "WIP", "VULNERABLE", 2],
        [11, 2, 2, "WIP", "VULNERABLE", null],
      ],
    });
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview("/domains/1?result=VULNERABLE");
    const first = await screen.findByRole("gridcell", { name: XSS_A });
    first.focus();

    fireEvent.keyDown(first, { key: "2", code: "Digit2" });
    const remaining = await screen.findByRole("gridcell", {
      name: "SQLi POST /b: 結果 脆弱性あり、進捗 診断中",
    });
    await waitFor(() => expect(remaining).toHaveFocus());
    // 何に変えたかと、フォーカスが移ったことを1つの文で読み上げる
    expect(screen.getByRole("status")).toHaveTextContent(
      "結果を「問題なし」にしました。条件から外れたため、隣のセルへ移動しました",
    );

    fireEvent.keyDown(remaining, { key: "2", code: "Digit2" });
    await waitFor(() => expect(screen.getByRole("button", { name: "条件を解除" })).toHaveFocus());
    expect(screen.getByRole("status")).toHaveTextContent(
      "結果を「問題なし」にしました。条件に一致する診断項目がなくなりました",
    );
  });

  it("保存中に閉じて開き直しても、保存が終わればそのバージョンでメモを保存する", async () => {
    const saving = deferred<Awaited<ReturnType<typeof api.updateTestItemApi>>>();
    vi.mocked(api.updateTestItemApi).mockReturnValueOnce(saving.promise);
    renderOverview("/domains/1?test=10");
    let panel = await screen.findByRole("complementary", { name: "XSS" });
    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalledTimes(1));
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(panel).not.toBeInTheDocument());

    fireEvent.keyDown(screen.getByRole("gridcell", { name: XSS_A }), { key: "Enter" });
    panel = await screen.findByRole("complementary", { name: "XSS" });
    // 保存の後に取り直す詳細も新しいバージョンを返す
    vi.mocked(api.fetchTestItemApi).mockResolvedValue({ ...detail, version: 2 });
    await act(async () => saving.resolve({ ...detail, version: 2 }));
    const saveButton = within(panel).getByRole("button", { name: "メモを保存" });
    await waitFor(() => expect(saveButton).not.toHaveAttribute("aria-busy"));

    vi.mocked(api.updateTestItemApi).mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(saveButton);
    await waitFor(() =>
      expect(api.updateTestItemApi).toHaveBeenLastCalledWith(10, { note: "初期メモ", version: 2 }),
    );
  });

  it("パネルを閉じた後にメモが競合したら、保存されていないことを通知で知らせる", async () => {
    const errorToast = vi.spyOn(toast, "error");
    const saving = deferred<Awaited<ReturnType<typeof api.updateTestItemApi>>>();
    vi.mocked(api.updateTestItemApi).mockReturnValueOnce(saving.promise);
    renderOverview("/domains/1?test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });
    fireEvent.click(within(panel).getByRole("button", { name: "メモを保存" }));
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalledTimes(1));
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(panel).not.toBeInTheDocument());

    await act(async () => saving.reject(new ApiError(409, { error: "競合" }, "競合")));
    await waitFor(() =>
      expect(errorToast).toHaveBeenCalledWith(
        "メモは保存されていません。入力は下書きに残っています",
      ),
    );
  });

  it("条件から外れて項目のセルが消えた後にパネルを閉じたら、表で Tab が入るセルへフォーカスを戻す", async () => {
    vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
      ...matrix,
      cells: [
        [10, 1, 1, "WIP", "VULNERABLE", 2],
        [11, 2, 2, "WIP", "VULNERABLE", null],
      ],
    });
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    renderOverview("/domains/1?result=VULNERABLE&test=10");
    const panel = await screen.findByRole("complementary", { name: "XSS" });
    fireEvent.click(within(panel).getByRole("radio", { name: "問題なし" }));
    await waitFor(() =>
      expect(screen.queryByRole("gridcell", { name: XSS_A })).not.toBeInTheDocument(),
    );

    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(panel).not.toBeInTheDocument());
    expect(
      screen.getByRole("gridcell", { name: "SQLi POST /b: 結果 脆弱性あり、進捗 診断中" }),
    ).toHaveFocus();
  });

  describe("遷移フローのマトリクス", () => {
    const withFlows = buildTestMatrix({
      ...matrix,
      flows: [
        { id: 1, name: "購入" },
        { id: 2, name: "退会" },
      ],
      flowPerspectives: [{ id: 5, title: "手順飛ばし", category: "業務", sortOrder: 9 }],
      // 2番目は flowId。エンドポイントの ID と重なっても別のマトリクスに出す
      flowCells: [[20, 1, 5, "NOT_STARTED", "UNDETERMINED", null]],
    });

    it("遷移フロー × 診断観点を別の表に出し、セルの値を数字キーで変える", async () => {
      vi.mocked(api.fetchTestMatrixApi).mockResolvedValue(withFlows);
      vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
      renderOverview();
      const flowGrid = await screen.findByRole("grid", {
        name: "遷移フローの診断項目マトリクス",
      });
      expect(
        within(flowGrid)
          .getAllByRole("rowheader")
          .map((th) => th.textContent),
      ).toEqual(["購入", "退会"]);
      expect(
        within(flowGrid).getByRole("gridcell", { name: "手順飛ばし 退会: 項目なし" }),
      ).toBeInTheDocument();
      const cell = within(flowGrid).getByRole("gridcell", {
        name: "手順飛ばし 購入: 結果 未判定、進捗 未着手",
      });
      cell.focus();
      fireEvent.keyDown(cell, { key: "4", code: "Digit4" });
      await waitFor(() =>
        expect(api.updateTestItemApi).toHaveBeenCalledWith(20, { result: "VULNERABLE" }),
      );
      expect(screen.getByRole("grid", { name: "診断項目マトリクス" })).toBeInTheDocument();
    });

    it("遷移フローが無いとき、項目が無いとき、それぞれの空の状態を示す", async () => {
      renderOverview();
      expect(await screen.findByText("遷移フローはまだありません。")).toBeInTheDocument();
      expect(screen.getByRole("grid", { name: "診断項目マトリクス" })).toBeInTheDocument();
      cleanup();

      vi.mocked(api.fetchTestMatrixApi).mockResolvedValue({
        ...withFlows,
        flowCells: [],
        flowPerspectives: [],
      });
      renderOverview();
      expect(await screen.findByText("遷移フローの診断項目はまだありません。")).toBeInTheDocument();
    });

    it("条件に合うセルが無いマトリクスは隠し、どちらにも無いときだけ空の状態を1つ示す", async () => {
      vi.mocked(api.fetchTestMatrixApi).mockResolvedValue(withFlows);
      renderOverview("/domains/1?result=VULNERABLE");
      expect(await screen.findByRole("grid", { name: "診断項目マトリクス" })).toBeInTheDocument();
      expect(
        screen.queryByRole("grid", { name: "遷移フローの診断項目マトリクス" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("遷移フローはまだありません。")).not.toBeInTheDocument();
      cleanup();

      renderOverview("/domains/1?result=PASSED");
      expect(await screen.findByText("条件に一致する診断項目はありません。")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "条件を解除" })).toHaveLength(1);
    });
  });
});
