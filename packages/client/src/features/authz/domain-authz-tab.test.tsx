// @vitest-environment jsdom
import { AUTHZ_FINDING_TEMPLATE_TITLE, type AuthzMatrixPageResponse } from "@riskarm/shared";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import { ApiError } from "../../shared/api/client";
import { authzKeys } from "../../shared/api/query-keys";
import { createTestQueryClient, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as templatesApi from "../templates/api";
import * as api from "./api";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));
vi.mock("../templates/api", () => ({ fetchTemplatesApi: vi.fn() }));
vi.mock("./api", () => ({
  fetchAuthzMatrixApi: vi.fn(),
  upsertAuthzCellApi: vi.fn(),
  splitEndpointApi: vi.fn(),
  fetchDeletedRolesApi: vi.fn(),
  createRoleApi: vi.fn(),
  renameRoleApi: vi.fn(),
  reorderRolesApi: vi.fn(),
  deleteRoleApi: vi.fn(),
  restoreRoleApi: vi.fn(),
}));

const matrix: AuthzMatrixPageResponse = {
  roles: [
    { id: 1, name: "管理者", sortOrder: 0 },
    { id: 2, name: "一般", sortOrder: 1 },
  ],
  endpoints: [{ id: 5, method: "GET", origin: "", path: "/admin" }],
  cells: [{ endpointId: 5, roleId: 2, target: "OWN", expected: "DENY", actual: "ALLOW", note: "" }],
  splitEndpointIds: [],
  findings: [],
};

const ADMIN_CELL = /^期待\s*未設定\s*結果\s*未確認$/;
const MISMATCH_CELL = /^期待\s*拒否\s*結果\s*許可\s*期待と結果が異なる$/;

function renderTab({
  route = "/domains/1/authz",
  deleted = false,
  isAdmin = false,
  queryClient,
}: {
  route?: string;
  deleted?: boolean;
  isAdmin?: boolean;
  queryClient?: QueryClient;
} = {}) {
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "member", isAdmin },
  });
  vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
    id: 1,
    name: "対象",
    description: "",
    url: "https://app.example.com",
    startDate: "",
    endDate: "",
    surveyItems: [],
    attributeIds: [],
    createdAt: "",
    deleted,
    deletedAt: null,
  });
  return renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route, queryClient });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue(matrix);
  vi.mocked(templatesApi.fetchTemplatesApi).mockResolvedValue({
    items: [
      {
        id: 8,
        title: AUTHZ_FINDING_TEMPLATE_TITLE,
        notFound: true,
        severity: null,
        feasibility: null,
        riskLevel: "その他",
      },
      {
        id: 9,
        title: AUTHZ_FINDING_TEMPLATE_TITLE,
        notFound: false,
        severity: "高",
        feasibility: "高",
        riskLevel: "高",
      },
    ],
    total: 2,
    page: 1,
    pageSize: 25,
  } as Awaited<ReturnType<typeof templatesApi.fetchTemplatesApi>>);
});

describe("認可タブ", () => {
  it("不一致のセルは文字で示し、数字キーで結果、Shift と数字キーで期待を設定する", async () => {
    vi.mocked(api.upsertAuthzCellApi).mockReturnValue(new Promise(() => {}));
    renderTab();
    expect(await screen.findByRole("gridcell", { name: MISMATCH_CELL })).toBeInTheDocument();
    const cell = screen.getByRole("gridcell", { name: ADMIN_CELL });

    fireEvent.keyDown(cell, { key: "2", code: "Digit2" });
    await waitFor(() =>
      expect(api.upsertAuthzCellApi).toHaveBeenCalledWith(
        { endpointId: 5, roleId: 1, target: "OWN" },
        { actual: "DENY" },
      ),
    );
    fireEvent.keyDown(cell, { key: '"', code: "Digit1", shiftKey: true });
    expect(
      await screen.findByRole("gridcell", {
        name: /^期待\s*許可\s*結果\s*拒否\s*期待と結果が異なる$/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status", { hidden: true })).toHaveTextContent(
      "期待を「許可」にしました。期待と結果が不一致です",
    );

    fireEvent.keyDown(cell, { key: "#", code: "Digit3", shiftKey: true });
    expect(
      await screen.findByRole("gridcell", { name: /^期待\s*未設定\s*結果\s*拒否$/ }),
    ).toBeInTheDocument();
  });

  it("ロール列の右の余白の列は、見出しにもセルにも数えない", async () => {
    renderTab();
    await screen.findByRole("gridcell", { name: MISMATCH_CELL });
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "エンドポイント",
      "管理者",
      "一般",
    ]);
    expect(screen.getAllByRole("gridcell")).toHaveLength(2);
  });

  it("不一致の多い順に行を並べ、並べた後に値を変えても行を動かさない", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      endpoints: [{ id: 4, method: "GET", origin: "", path: "/" }, ...matrix.endpoints],
    });
    vi.mocked(api.upsertAuthzCellApi).mockReturnValue(new Promise(() => {}));
    renderTab();
    const rowOrder = () => screen.getAllByRole("rowheader").map((th) => th.textContent);
    await screen.findByRole("gridcell", { name: MISMATCH_CELL });
    expect(rowOrder()).toEqual(["GET /", "GET /admin"]);
    const resort = screen.getByRole("button", { name: "並べ直す" });
    expect(resort).toHaveAttribute("aria-disabled", "true");

    fireEvent.change(screen.getByRole("combobox", { name: "並び順" }), {
      target: { value: "mismatch" },
    });
    expect(rowOrder()).toEqual(["GET /admin", "GET /"]);

    // 不一致を直しても行は動かさず、並べ直すボタンで並べ直す
    fireEvent.keyDown(screen.getByRole("gridcell", { name: MISMATCH_CELL }), {
      key: "2",
      code: "Digit2",
    });
    await waitFor(() => expect(screen.queryByRole("gridcell", { name: MISMATCH_CELL })).toBeNull());
    expect(rowOrder()).toEqual(["GET /admin", "GET /"]);
    expect(resort).not.toHaveAttribute("aria-disabled");
    fireEvent.click(resort);
    expect(rowOrder()).toEqual(["GET /", "GET /admin"]);
    expect(resort).toHaveAttribute("aria-disabled", "true");
  });

  it("並び順と削除済みのロールの表示を URL に残し、URL から復元する", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      endpoints: [{ id: 4, method: "GET", origin: "", path: "/" }, ...matrix.endpoints],
    });
    vi.mocked(api.fetchDeletedRolesApi).mockResolvedValue([deletedRole]);
    renderTab({ route: "/domains/1/authz?sort=mismatch&deleted=include", isAdmin: true });

    expect(await screen.findByRole("columnheader", { name: "旧ロール（削除済み）" })).toBeVisible();
    expect(screen.getByRole("switch", { name: "削除済みも表示" })).toBeChecked();
    expect(screen.getByRole("combobox", { name: "並び順" })).toHaveValue("mismatch");
    expect(screen.getAllByRole("rowheader").map((th) => th.textContent)).toEqual([
      "GET /admin",
      "GET /",
    ]);

    fireEvent.change(screen.getByRole("combobox", { name: "並び順" }), {
      target: { value: "endpoint" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "削除済みも表示" }));
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("不一致のセルのパネルから、認可不備のテンプレートとエンドポイントを入れて Finding を作成できる", async () => {
    renderTab();
    fireEvent.keyDown(await screen.findByRole("gridcell", { name: MISMATCH_CELL }), {
      key: "Enter",
    });

    const panel = await screen.findByRole("complementary", { name: "一般" });
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get("endpoint")).toBe("5"),
    );
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("role")).toBe("2"));
    expect(await within(panel).findByRole("link", { name: "Findingを作成" })).toHaveAttribute(
      "href",
      "/domains/1/findings/add?endpointId=5&roleId=2&templateId=9",
    );
    expect(within(panel).getByRole("radio", { name: "拒否", checked: true })).toBeInTheDocument();
  });

  it("他の利用者のデータのセルを開き、分割を解除すると自分のデータのセルを開き直す", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      splitEndpointIds: [5],
      cells: [
        ...matrix.cells,
        { endpointId: 5, roleId: 2, target: "OTHER", expected: "DENY", actual: "ALLOW", note: "" },
      ],
    });
    vi.mocked(api.splitEndpointApi).mockResolvedValue({ endpointId: 5, split: false });
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2&target=OTHER" });

    const panel = await screen.findByRole("complementary", { name: "一般（他の利用者のデータ）" });
    expect(await within(panel).findByRole("link", { name: "Findingを作成" })).toHaveAttribute(
      "href",
      "/domains/1/findings/add?endpointId=5&roleId=2&target=OTHER&templateId=9",
    );
    fireEvent.click(within(panel).getByRole("switch", { name: "ID でデータを指定する" }));
    await waitFor(() => expect(api.splitEndpointApi).toHaveBeenCalledWith(5, false));
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get("target")).toBeNull(),
    );
    expect(await screen.findByRole("complementary", { name: "一般" })).toBeInTheDocument();
  });

  it("分割していないエンドポイントの他の利用者のデータの URL は、自分のデータのセルを開いて選ぶ", async () => {
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2&target=OTHER" });
    expect(await screen.findByRole("complementary", { name: "一般" })).toBeInTheDocument();
    expect(screen.getByRole("gridcell", { name: MISMATCH_CELL })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("キャッシュの表が分割前でも、取り直して分割済みなら他の利用者のデータのセルを開く", async () => {
    // Finding やロールの復元でサーバーが分割し直し、キャッシュの表がまだ古いとき
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(authzKeys.matrix(1), matrix);
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({ ...matrix, splitEndpointIds: [5] });
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2&target=OTHER", queryClient });
    expect(
      await screen.findByRole("complementary", { name: "一般（他の利用者のデータ）" }),
    ).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("target")).toBe("OTHER");
  });

  it("自分のデータを表示している他の利用者のデータの URL で分割すると、自分のデータのセルを開いたままにする", async () => {
    vi.mocked(api.splitEndpointApi).mockResolvedValue({ endpointId: 5, split: true });
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2&target=OTHER" });
    const panel = await screen.findByRole("complementary", { name: "一般" });
    fireEvent.click(within(panel).getByRole("switch", { name: "ID でデータを指定する" }));
    await waitFor(() => expect(api.splitEndpointApi).toHaveBeenCalledWith(5, true));
    expect(screen.getByRole("complementary", { name: "一般" })).toBeInTheDocument();
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get("target")).toBeNull(),
    );
  });

  it("分割の解除の送信中に別のセルを開いたら、解除できてもそのセルを開いたままにする", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({ ...matrix, splitEndpointIds: [5] });
    let resolve!: (value: { endpointId: number; split: boolean }) => void;
    vi.mocked(api.splitEndpointApi).mockReturnValue(
      new Promise((res) => {
        resolve = res;
      }),
    );
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2&target=OTHER" });
    const panel = await screen.findByRole("complementary", { name: "一般（他の利用者のデータ）" });
    fireEvent.click(within(panel).getByRole("switch", { name: "ID でデータを指定する" }));
    await waitFor(() => expect(api.splitEndpointApi).toHaveBeenCalledWith(5, false));
    fireEvent.click(screen.getByRole("gridcell", { name: ADMIN_CELL }));
    await screen.findByRole("complementary", { name: "管理者" });
    await act(async () => resolve({ endpointId: 5, split: false }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.getByRole("complementary", { name: "管理者" })).toBeInTheDocument();
  });

  it("表を取り直せなければ、古いキャッシュで他の利用者のデータの URL を置き換えない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(authzKeys.matrix(1), matrix);
    vi.mocked(api.fetchAuthzMatrixApi).mockRejectedValue(new ApiError(500, null, "失敗"));
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2&target=OTHER", queryClient });
    await screen.findByRole("complementary", { name: "一般" });
    await waitFor(() => expect(api.fetchAuthzMatrixApi).toHaveBeenCalled());
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    // nuqs は URL の書き換えを 300ms まとめるので、それより長く待つ
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(new URLSearchParams(window.location.search).get("target")).toBe("OTHER");
  });

  it("分割の解除が失敗したら、他の利用者のデータのセルを開いたままにする", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({ ...matrix, splitEndpointIds: [5] });
    let reject!: (error: unknown) => void;
    vi.mocked(api.splitEndpointApi).mockReturnValue(
      new Promise((_, rej) => {
        reject = rej;
      }),
    );
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2&target=OTHER" });
    const panel = await screen.findByRole("complementary", { name: "一般（他の利用者のデータ）" });
    fireEvent.click(within(panel).getByRole("switch", { name: "ID でデータを指定する" }));
    await waitFor(() => expect(api.splitEndpointApi).toHaveBeenCalledWith(5, false));
    await act(async () => reject(new ApiError(409, null, "紐づいている")));
    await waitFor(() =>
      expect(
        within(screen.getByRole("complementary", { name: /^一般/ })).getByRole("switch", {
          name: "ID でデータを指定する",
        }),
      ).toBeChecked(),
    );
    expect(
      screen.getByRole("complementary", { name: "一般（他の利用者のデータ）" }),
    ).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("target")).toBe("OTHER");
  });

  it("他の利用者のデータに Finding が紐づいている間は、分割を解除させない", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      splitEndpointIds: [5],
      findings: [
        { endpointId: 5, roleId: 2, target: "OTHER", findingId: 30, title: "IDOR", status: "WIP" },
      ],
    });
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2" });
    const panel = await screen.findByRole("complementary", { name: "一般" });
    expect(within(panel).getByRole("switch", { name: "ID でデータを指定する" })).toBeDisabled();
  });

  it("期待が許可で結果が拒否のセルでは、テンプレートを探さずに Finding の作成を開く", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      cells: [
        { endpointId: 5, roleId: 2, target: "OWN", expected: "ALLOW", actual: "DENY", note: "" },
      ],
    });
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2" });
    const panel = await screen.findByRole("complementary", { name: "一般" });

    expect(await within(panel).findByRole("link", { name: "Findingを作成" })).toHaveAttribute(
      "href",
      "/domains/1/findings/add?endpointId=5&roleId=2",
    );
    expect(templatesApi.fetchTemplatesApi).not.toHaveBeenCalled();
  });

  it("セルに紐づく Finding があれば、セルに示し、パネルでは作成の代わりにその Finding を開ける", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      findings: [
        {
          endpointId: 5,
          roleId: 2,
          target: "OWN",
          findingId: 30,
          title: "一般で管理画面",
          status: "WIP",
        },
      ],
    });
    renderTab();
    fireEvent.keyDown(
      await screen.findByRole("gridcell", {
        name: /^期待\s*拒否\s*結果\s*許可\s*期待と結果が異なる\s*Findingあり$/,
      }),
      { key: "Enter" },
    );

    const panel = await screen.findByRole("complementary", { name: "一般" });
    expect(within(panel).getByRole("link", { name: /一般で管理画面/ })).toHaveAttribute(
      "href",
      "/findings/30",
    );
    expect(within(panel).queryByRole("link", { name: "Findingを作成" })).not.toBeInTheDocument();
  });

  it("メモは入力欄から離れたときと、パネルを閉じたときに保存する", async () => {
    vi.mocked(api.upsertAuthzCellApi).mockImplementation(async (key, patch) => ({
      ...key,
      expected: null,
      actual: "UNVERIFIED",
      note: patch.note ?? "",
      updatedAt: "",
    }));
    renderTab({ route: "/domains/1/authz?endpoint=5&role=1" });
    const panel = await screen.findByRole("complementary", { name: "管理者" });
    const note = within(panel).getByRole("textbox", { name: "メモ" });

    fireEvent.change(note, { target: { value: "確認済み" } });
    fireEvent.blur(note);
    await waitFor(() =>
      expect(api.upsertAuthzCellApi).toHaveBeenLastCalledWith(
        { endpointId: 5, roleId: 1, target: "OWN" },
        { note: "確認済み" },
      ),
    );

    fireEvent.change(note, { target: { value: "閉じる前" } });
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(panel).not.toBeInTheDocument());
    await waitFor(() =>
      expect(api.upsertAuthzCellApi).toHaveBeenLastCalledWith(
        { endpointId: 5, roleId: 1, target: "OWN" },
        { note: "閉じる前" },
      ),
    );
  });

  it("メモの保存に失敗したら入力を残して欄の下に示し、次に離れたときに送り直す", async () => {
    vi.mocked(api.upsertAuthzCellApi)
      .mockRejectedValueOnce(new ApiError(500, { error: "保存先が一時的に使えません" }, ""))
      .mockImplementationOnce(async (key, patch) => ({
        ...key,
        expected: null,
        actual: "UNVERIFIED",
        note: patch.note ?? "",
        updatedAt: "",
      }));
    renderTab({ route: "/domains/1/authz?endpoint=5&role=1" });
    const panel = await screen.findByRole("complementary", { name: "管理者" });
    const note = within(panel).getByRole("textbox", { name: "メモ" });

    fireEvent.change(note, { target: { value: "確認済み" } });
    fireEvent.blur(note);
    expect(await within(panel).findByText(/メモを保存できませんでした/)).toBeInTheDocument();
    expect(note).toHaveValue("確認済み");

    // 保存済みの値へ戻したら、送らずに失敗の表示を消す
    fireEvent.change(note, { target: { value: "" } });
    fireEvent.blur(note);
    expect(within(panel).queryByText(/メモを保存できませんでした/)).not.toBeInTheDocument();
    expect(api.upsertAuthzCellApi).toHaveBeenCalledTimes(1);

    fireEvent.change(note, { target: { value: "確認済み" } });
    fireEvent.blur(note);
    await waitFor(() => expect(api.upsertAuthzCellApi).toHaveBeenCalledTimes(2));
    expect(api.upsertAuthzCellApi).toHaveBeenLastCalledWith(
      { endpointId: 5, roleId: 1, target: "OWN" },
      { note: "確認済み" },
    );
    // 保存できた値は送り直さない
    fireEvent.blur(note);
    await act(async () => {});
    expect(api.upsertAuthzCellApi).toHaveBeenCalledTimes(2);
  });

  it("認可不備のテンプレートを探せなければ再試行と、テンプレートなしの作成を別に示す", async () => {
    vi.mocked(templatesApi.fetchTemplatesApi).mockRejectedValueOnce(
      new ApiError(500, { error: "テンプレートの検索に失敗しました" }, ""),
    );
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2" });
    const panel = await screen.findByRole("complementary", { name: "一般" });

    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "認可不備のテンプレートを取得できませんでした",
    );
    expect(
      within(panel).getByRole("link", { name: "テンプレートなしでFindingを作成" }),
    ).toHaveAttribute("href", "/domains/1/findings/add?endpointId=5&roleId=2");
    expect(within(panel).queryByRole("link", { name: "Findingを作成" })).not.toBeInTheDocument();

    fireEvent.click(within(panel).getByRole("button", { name: "再試行" }));
    expect(await within(panel).findByRole("link", { name: "Findingを作成" })).toHaveAttribute(
      "href",
      "/domains/1/findings/add?endpointId=5&roleId=2&templateId=9",
    );
  });

  it("片方だけや正の整数以外の URL ではパネルを開かない", async () => {
    for (const search of ["?endpoint=5", "?endpoint=5&role=0"]) {
      const { unmount } = renderTab({ route: `/domains/1/authz${search}` });
      await screen.findByRole("grid");
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      unmount();
    }
  });

  it.each([
    ["", matrix.endpoints],
    ["エンドポイントが無くても、", []],
  ])("ロール名が重複したら入力欄にエラーを出し、%s追加できたら列を加える", async (_, endpoints) => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({ ...matrix, endpoints, cells: [] });
    vi.mocked(api.createRoleApi)
      .mockRejectedValueOnce(
        new ApiError(
          409,
          { error: "同じ名前のロールが存在します" },
          "同じ名前のロールが存在します",
        ),
      )
      .mockResolvedValueOnce({
        id: 3,
        domainId: 1,
        name: "閲覧者",
        sortOrder: 2,
        deleted: false,
        deletedAt: null,
        createdAt: "",
        updatedAt: "",
      });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "ロールを追加" }));
    const dialog = await screen.findByRole("dialog", { name: "ロールの追加" });
    // 列の描画より先にフレームの処理が終わる状況でも、追加した列へフォーカスを移す
    const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 0;
    });
    const input = within(dialog).getByRole("textbox", { name: "ロール名" });

    fireEvent.change(input, { target: { value: "一般" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ロールを追加" }));
    expect(await within(dialog).findByText("同じ名前のロールが存在します")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "閲覧者" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ロールを追加" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(screen.getByRole("columnheader", { name: "閲覧者" })).toBeInTheDocument();
    // 追加した列のメニューのボタンへフォーカスを移す
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "ロール「閲覧者」の操作" })).toHaveFocus(),
    );
    frame.mockRestore();
    expect(api.fetchAuthzMatrixApi).toHaveBeenCalledTimes(1);
  });

  const deletedRole = {
    id: 4,
    domainId: 1,
    name: "旧ロール",
    sortOrder: 2,
    deleted: true,
    deletedAt: "",
    createdAt: "",
    updatedAt: "",
  };

  it.each([
    ["ロールの空の状態", "/domains/1/authz", true],
    // エンドポイントの空の状態のボタンは削除の前から表示されている
    ["エンドポイントの空の状態", "/domains/1/authz?deleted=include", false],
  ])(
    "最後のロールを削除したら、%sの「ロールを追加」へフォーカスを移す",
    async (_, route, hasEndpoints) => {
      vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
        ...matrix,
        roles: [{ id: 2, name: "一般", sortOrder: 0 }],
        endpoints: hasEndpoints ? matrix.endpoints : [],
        cells: hasEndpoints ? matrix.cells : [],
      });
      vi.mocked(api.fetchDeletedRolesApi).mockResolvedValue([{ ...deletedRole, id: 4 }]);
      vi.mocked(api.deleteRoleApi).mockResolvedValue({
        id: 2,
        domainId: 1,
        name: "一般",
        sortOrder: 0,
        deleted: true,
        deletedAt: "",
        createdAt: "",
        updatedAt: "",
      });
      renderTab({ route, isAdmin: true });
      const menu = await screen.findByRole("button", { name: "ロール「一般」の操作" });
      menu.focus();
      fireEvent.keyDown(menu, { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
      const confirm = await screen.findByRole("dialog", { name: /を削除してもよろしいですか/ });
      // 表の描き直しより先にフレームの処理が終わる状況でも、描画した空の状態のボタンへ移す
      const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
        callback(0);
        return 0;
      });
      try {
        fireEvent.click(within(confirm).getByRole("button", { name: "削除" }));
        await waitFor(() =>
          expect(
            screen.queryByRole("button", { name: "ロール「一般」の操作" }),
          ).not.toBeInTheDocument(),
        );
        await waitFor(() =>
          expect(screen.getByRole("button", { name: "ロールを追加" })).toHaveFocus(),
        );
        expect(screen.getAllByRole("button", { name: "ロールを追加" })).toHaveLength(1);
      } finally {
        frame.mockRestore();
      }
    },
  );

  it("管理者は削除済みのロールを表の右端の列で確かめて復元でき、並べ替えには有効なロールだけを送る", async () => {
    vi.mocked(api.fetchDeletedRolesApi).mockResolvedValue([deletedRole]);
    vi.mocked(api.restoreRoleApi).mockResolvedValue({ ...deletedRole, deleted: false });
    vi.mocked(api.reorderRolesApi).mockResolvedValue([
      { id: 2, name: "一般", sortOrder: 0 },
      { id: 1, name: "管理者", sortOrder: 1 },
    ]);
    renderTab({ isAdmin: true });
    await screen.findByRole("columnheader", { name: "一般" });
    expect(api.fetchDeletedRolesApi).not.toHaveBeenCalled();
    const legend = screen.getByRole("list", { name: "凡例" });
    expect(within(legend).queryByText("削除済みのロール")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "削除済みも表示" }));
    const header = await screen.findByRole("columnheader", { name: "旧ロール（削除済み）" });
    // 削除済みの列にはセルを出さず、斜線の意味を凡例に出す
    expect(screen.getAllByRole("gridcell")).toHaveLength(2);
    expect(within(legend).getByText("削除済みのロール")).toBeInTheDocument();
    expect(within(header).queryByRole("button", { name: /の操作$/ })).not.toBeInTheDocument();

    // 有効なロールの最後の列は右へ動かせず、並べ替えでは削除済みのロールを送らない
    const menu = screen.getByRole("button", { name: "ロール「一般」の操作" });
    menu.focus();
    fireEvent.keyDown(menu, { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "右へ移動" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "左へ移動" }));
    await waitFor(() => expect(api.reorderRolesApi).toHaveBeenCalledWith(1, [2, 1]));

    // 復元したロールのセルは表に無いので、表を取り直す。列は有効な列に移り、そのメニューへフォーカスを移す
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      roles: [...matrix.roles, { id: 4, name: "旧ロール", sortOrder: 2 }],
    });
    vi.mocked(api.fetchDeletedRolesApi).mockResolvedValue([]);
    fireEvent.click(within(header).getByRole("button", { name: "ロール「旧ロール」を復元" }));
    await waitFor(() => expect(api.restoreRoleApi).toHaveBeenCalledWith(4));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "ロール「旧ロール」の操作" })).toHaveFocus(),
    );
    expect(
      screen.queryByRole("columnheader", { name: "旧ロール（削除済み）" }),
    ).not.toBeInTheDocument();
    expect(within(legend).queryByText("削除済みのロール")).not.toBeInTheDocument();
  });

  it("有効なロールが無くても、削除済みも表示では削除済みの列を出して復元できる", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({ ...matrix, roles: [], cells: [] });
    vi.mocked(api.fetchDeletedRolesApi).mockResolvedValue([deletedRole]);
    renderTab({ isAdmin: true });
    expect(await screen.findByText("ロールはまだありません。")).toBeInTheDocument();
    // ロールを追加するための画面にする。表のための並べ替え・凡例・キー操作は出さない
    expect(screen.getAllByRole("button", { name: "ロールを追加" })).toHaveLength(1);
    expect(screen.queryByRole("combobox", { name: "並び順" })).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "凡例" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "すべてのキー操作" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "削除済みも表示" }));
    const header = await screen.findByRole("columnheader", { name: "旧ロール（削除済み）" });
    expect(within(header).getByRole("button", { name: "ロール「旧ロール」を復元" })).toBeVisible();
    expect(screen.queryByRole("gridcell")).not.toBeInTheDocument();
    // 凡例には列の斜線の意味だけを出す
    const legend = screen.getByRole("list", { name: "凡例" });
    expect(legend).toHaveTextContent("削除済みのロール");
    expect(legend).not.toHaveTextContent("期待と結果が異なる");
  });

  it("エンドポイントが無くても、削除済みも表示では削除済みのロールを復元できる", async () => {
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({ ...matrix, endpoints: [], cells: [] });
    vi.mocked(api.fetchDeletedRolesApi).mockResolvedValue([deletedRole]);
    renderTab({ isAdmin: true });
    expect(await screen.findByText("エンドポイントはまだありません。")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "削除済みも表示" }));
    const header = await screen.findByRole("columnheader", { name: "旧ロール（削除済み）" });
    expect(screen.getByText("エンドポイントはまだありません。")).toBeInTheDocument();

    // 復元した列は有効な列に移り、そのメニューへフォーカスを移す
    vi.mocked(api.fetchAuthzMatrixApi).mockResolvedValue({
      ...matrix,
      endpoints: [],
      cells: [],
      roles: [...matrix.roles, { id: 4, name: "旧ロール", sortOrder: 2 }],
    });
    vi.mocked(api.restoreRoleApi).mockResolvedValue({ ...deletedRole, deleted: false });
    vi.mocked(api.fetchDeletedRolesApi).mockResolvedValue([]);
    fireEvent.click(within(header).getByRole("button", { name: "ロール「旧ロール」を復元" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "ロール「旧ロール」の操作" })).toHaveFocus(),
    );
  });

  it("一般ユーザーには削除済みのロールを出さない", async () => {
    renderTab();
    expect(await screen.findByRole("button", { name: "ロール「一般」の操作" })).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "削除済みも表示" })).not.toBeInTheDocument();
  });

  it("削除済みのドメインでは値もロールも変えさせない", async () => {
    renderTab({ route: "/domains/1/authz?endpoint=5&role=2", deleted: true, isAdmin: true });
    const panel = await screen.findByRole("complementary", { name: "一般" });
    expect(within(panel).getByRole("radio", { name: "拒否", checked: true })).toBeDisabled();
    expect(within(panel).queryByRole("link", { name: "Findingを作成" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ロールを追加" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /の操作$/ })).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("gridcell", { name: MISMATCH_CELL }), {
      key: "2",
      code: "Digit2",
    });
    expect(api.upsertAuthzCellApi).not.toHaveBeenCalled();
  });
});
