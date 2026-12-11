// @vitest-environment jsdom
import { ENDPOINT_CONFLICT, type EndpointListResponse, endpointOptionLabel } from "@riskarm/shared";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import { ApiError } from "../../shared/api/client";
import { toast } from "../../shared/components/toast";
import {
  answerConfirm,
  chooseInCombobox,
  listResponse,
  renderWithProviders,
} from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as testItemApi from "../test-items/api";
import * as userApi from "../users/api";
import * as endpointApi from "./api";
import { EndpointImportPage } from "./pages/endpoint-import-page";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));

vi.mock("../users/api", () => ({ fetchUserOptionsApi: vi.fn() }));

vi.mock("../test-items/api", () => ({ bulkUpdateTestItemsApi: vi.fn() }));

vi.mock("../scan-runs/api", () => ({ fetchScanRunsApi: vi.fn().mockResolvedValue([]) }));

vi.mock("./api", () => ({
  fetchEndpointsApi: vi.fn(),
  fetchEndpointOptionsApi: vi.fn(),
  fetchEndpointApi: vi.fn(),
  createEndpointApi: vi.fn(),
  importEndpointsApi: vi.fn(),
  updateEndpointApi: vi.fn(),
  deleteEndpointApi: vi.fn(),
  bulkDeleteEndpointsApi: vi.fn(),
  bulkRestoreEndpointsApi: vi.fn(),
  restoreEndpointApi: vi.fn(),
}));

const loginAs = (isAdmin: boolean) =>
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: isAdmin ? "admin" : "member", isAdmin },
  });

type EndpointListItem = EndpointListResponse["items"][number];

const endpoint = (overrides: Partial<EndpointListItem>): EndpointListItem => {
  const base: Omit<EndpointListItem, "label"> = {
    id: 1,
    domainId: 1,
    origin: "",
    method: "GET",
    path: "/users/{id}",
    description: "",
    parameters: [],
    source: "manual",
    assigneeUserId: null,
    version: 1,
    deleted: false,
    deletedAt: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    ...overrides,
  };
  return { label: endpointOptionLabel(base, "https://app.example.com/"), ...base };
};

function renderAt(route: string) {
  return renderWithProviders(
    <Routes>
      {domainDetailRoutes()}
      <Route path="/domains/:id/endpoints/import" element={<EndpointImportPage />} />
    </Routes>,
    { route },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(userApi.fetchUserOptionsApi).mockResolvedValue([
    { id: 1, label: "member" },
    { id: 2, label: "tester" },
  ]);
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
});

/** 行末の「…」メニューを開く */
async function openRowMenu(label: string) {
  const trigger = await screen.findByRole("button", { name: `エンドポイント ${label} の操作` });
  // jsdom は文書からの最初のフォーカス移動で window の blur を出し、Radix のメニューが閉じる。
  // 先にボタンへフォーカスを移しておく
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
  await screen.findByRole("menu");
}

describe("EndpointListPage", () => {
  it("一覧を表示し、空のオリジンにはドメインのオリジンを示す。一般ユーザーには削除を出さない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({}), endpoint({ id: 2, origin: "https://api.example.com" })]),
    );
    renderAt("/domains/1/endpoints");

    const table = await screen.findByRole("table", { name: "エンドポイント一覧" });
    expect(await within(table).findByText("https://app.example.com")).toBeInTheDocument();
    expect(within(table).getByText("https://api.example.com")).toBeInTheDocument();
    expect(within(table).queryByRole("button", { name: /の操作$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "削除済みも表示" })).not.toBeInTheDocument();
  });

  it("オリジン・パラメータ・登録方法で検索して取得する", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([endpoint({})]));
    renderAt("/domains/1/endpoints");

    fireEvent.change(await screen.findByRole("searchbox", { name: "オリジンで検索" }), {
      target: { value: "api.example" },
    });
    fireEvent.change(screen.getByRole("searchbox", { name: "パラメータで検索" }), {
      target: { value: "token" },
    });
    const source = screen.getByRole("combobox", { name: "登録方法で検索" });
    expect(within(source).getByRole("option", { name: "Burp Suite" })).toHaveValue("burp");
    fireEvent.change(source, { target: { value: "openapi" } });

    await waitFor(() =>
      expect(endpointApi.fetchEndpointsApi).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          filters: expect.objectContaining({
            origin: "api.example",
            parameters: "token",
            source: "openapi",
          }),
        }),
        {},
      ),
    );
  });

  it("削除済みも表示を切り替えても、追加のパネルと保存していない入力を残す", async () => {
    loginAs(true);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([]));
    renderAt("/domains/1/endpoints");

    fireEvent.click(await screen.findByRole("button", { name: "エンドポイントを追加" }));
    const panel = await screen.findByRole("complementary", { name: "エンドポイントの追加" });
    const path = within(panel).getByRole("textbox", { name: /パス/ });
    fireEvent.change(path, { target: { value: "/login" } });
    const toggle = screen.getByRole("switch", { name: "削除済みも表示" });
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(path).toHaveValue("/login");
  });

  it("削除済みを表示しないときは、URL に削除日時の並びがあっても既定の並びで取得する", async () => {
    loginAs(true);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([]));
    renderAt("/domains/1/endpoints?sort=deletedAt");
    await waitFor(() =>
      expect(endpointApi.fetchEndpointsApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ sort: "path" }),
        {},
      ),
    );
  });

  it("追加のパネルで入力した値を送り、閉じる", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([]));
    vi.mocked(endpointApi.createEndpointApi).mockResolvedValue({
      ...endpoint({ id: 3 }),
      label: "POST https://app.example.com/login",
    });
    renderAt("/domains/1/endpoints");

    fireEvent.click(await screen.findByRole("button", { name: "エンドポイントを追加" }));
    const panel = await screen.findByRole("complementary", { name: "エンドポイントの追加" });
    await chooseInCombobox(within(panel).getByRole("button", { name: /メソッド/ }), "post");
    fireEvent.change(within(panel).getByRole("textbox", { name: /パス/ }), {
      target: { value: "/login" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "パラメータを追加" }));
    fireEvent.change(within(panel).getByRole("textbox", { name: "パラメータ 1 の名前" }), {
      target: { value: "user" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "エンドポイントを追加" }));

    await waitFor(() =>
      expect(endpointApi.createEndpointApi).toHaveBeenCalledWith(1, {
        method: "POST",
        path: "/login",
        origin: "",
        description: "",
        parameters: [{ name: "user", in: "query", required: false }],
        assigneeUserId: null,
      }),
    );
    await waitFor(() => expect(panel).not.toBeInTheDocument());
  });

  it("?endpoint=ID で編集パネルを開き、version を付けて送り、409 は理由をパネルに示す", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([endpoint({})]));
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({ version: 3 }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    vi.mocked(endpointApi.updateEndpointApi).mockRejectedValue(
      new ApiError(
        409,
        { code: "duplicate" },
        "同じメソッド・オリジン・パスのエンドポイントが既にあります",
      ),
    );
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    const path = await within(panel).findByRole("textbox", { name: /パス/ });
    fireEvent.change(path, { target: { value: "/users/{userId}" } });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(endpointApi.updateEndpointApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ path: "/users/{userId}", version: 3 }),
      ),
    );
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "同じメソッド・オリジン・パスのエンドポイントが既にあります",
    );
  });

  it("担当者を選び、診断項目へ反映するかを付けて送る。一覧には担当者の名前を示す", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({ assigneeUserId: 1 })]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({ assigneeUserId: 1 }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    vi.mocked(endpointApi.updateEndpointApi).mockResolvedValue({
      ...endpoint({ assigneeUserId: 2, version: 2 }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    renderAt("/domains/1/endpoints?endpoint=1");

    const table = await screen.findByRole("table", { name: "エンドポイント一覧" });
    expect(await within(table).findByText("member")).toBeInTheDocument();
    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    await chooseInCombobox(await within(panel).findByRole("button", { name: /担当者/ }), "tester");
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(endpointApi.updateEndpointApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ assigneeUserId: 2, applyAssigneeToTestItems: false, version: 1 }),
      ),
    );
  });

  it("担当者を変えずに診断項目へ反映すると今の担当者を送り、変えた項目を元に戻せる", async () => {
    loginAs(false);
    const success = vi.spyOn(toast, "success");
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({ assigneeUserId: 1 })]),
    );
    const detail = {
      ...endpoint({ assigneeUserId: 1 }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    };
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue(detail);
    vi.mocked(endpointApi.updateEndpointApi).mockResolvedValue({
      ...detail,
      version: 2,
      changedTestItems: [
        { id: 10, assigneeUserId: null },
        { id: 11, assigneeUserId: 2 },
      ],
    });
    vi.mocked(testItemApi.bulkUpdateTestItemsApi).mockImplementation(async (_domainId, params) => ({
      updatedIds: params.testItemIds,
    }));
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    fireEvent.click(
      await within(panel).findByRole("checkbox", { name: "診断項目の担当者にも設定する" }),
    );
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(endpointApi.updateEndpointApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ assigneeUserId: 1, applyAssigneeToTestItems: true }),
      ),
    );
    await waitFor(() =>
      expect(success).toHaveBeenCalledWith(
        "エンドポイントを更新し、診断項目2件の担当者を変更しました",
        expect.anything(),
      ),
    );
    const options = success.mock.calls.find(([message]) => String(message).includes("2件"))?.[1];
    const { unmount } = render((options as { action: React.ReactElement }).action);
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    unmount();

    await waitFor(() => expect(testItemApi.bulkUpdateTestItemsApi).toHaveBeenCalledTimes(2));
    expect(
      vi.mocked(testItemApi.bulkUpdateTestItemsApi).mock.calls.map(([, params]) => params),
    ).toEqual(
      expect.arrayContaining([
        { testItemIds: [10], assigneeUserId: null },
        { testItemIds: [11], assigneeUserId: 2 },
      ]),
    );
  });

  it("担当者を変えずに保存すると担当者を送らない。選択肢に無い担当者はそのことを示す", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({ assigneeUserId: 9 })]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({ assigneeUserId: 9 }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    vi.mocked(endpointApi.updateEndpointApi).mockResolvedValue({
      ...endpoint({ assigneeUserId: 9, version: 2 }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    renderAt("/domains/1/endpoints?endpoint=1");

    const table = await screen.findByRole("table", { name: "エンドポイント一覧" });
    expect(await within(table).findByText("一覧に無い担当者")).toBeInTheDocument();
    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    fireEvent.change(await within(panel).findByRole("textbox", { name: /説明/ }), {
      target: { value: "更新" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    await waitFor(() => expect(endpointApi.updateEndpointApi).toHaveBeenCalled());
    const [, params] = vi.mocked(endpointApi.updateEndpointApi).mock.calls[0];
    expect(params).toMatchObject({ description: "更新" });
    expect(params).not.toHaveProperty("assigneeUserId");
    expect(params).not.toHaveProperty("applyAssigneeToTestItems");
  });

  it("パスのリンクで編集パネルを開くと、同じリンクのまま開いた行を示し、閉じるとそのリンクへ戻す", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([endpoint({})]));
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({}),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    renderAt("/domains/1/endpoints");

    const link = await screen.findByRole("link", { name: /を編集$/ });
    link.focus();
    fireEvent.click(link);
    await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    // URL が変わっても一覧のセルを作り直さない（作り直すと閉じたときに戻る先が無くなる）
    expect(link.isConnected).toBe(true);
    expect(link.closest("tr")).toHaveAttribute("aria-current", "true");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
    expect(link).toHaveFocus();
  });

  it("行を押すと編集のパネルを開き、削除済みの行では見るだけのパネルを開く", async () => {
    loginAs(true);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([
        endpoint({ description: "利用者詳細" }),
        endpoint({ id: 9, path: "/old", description: "旧画面", deleted: true }),
      ]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockImplementation(async (id) => ({
      ...(id === 9
        ? endpoint({ id: 9, path: "/old", description: "旧画面", deleted: true })
        : endpoint({})),
      domain: { id: 1, name: "対象", url: "", deleted: false },
    }));
    renderAt("/domains/1/endpoints?deleted=include");

    fireEvent.click(await screen.findByText("旧画面"));
    const viewPanel = await screen.findByRole("complementary", { name: "エンドポイント" });
    // 一覧で省略したパスの全文をパネルで読める。入力欄と保存は出さない
    expect(await within(viewPanel).findByText("/old")).toBeInTheDocument();
    expect(within(viewPanel).queryByRole("textbox", { name: /パス/ })).not.toBeInTheDocument();
    expect(within(viewPanel).queryByRole("button", { name: "保存" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("利用者詳細"));
    expect(await screen.findByRole("complementary", { name: /^[A-Z]+ \// })).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toContain("endpoint=1"));
  });

  it("削除済みのドメインでは、パスのリンクで見るだけのパネルを開き、追加のパネルは開かない", async () => {
    loginAs(true);
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
      ...(await domainApi.fetchDomainApi(1)),
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    });
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([endpoint({})]));
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({}),
      domain: { id: 1, name: "対象", url: "", deleted: true },
    });
    renderAt("/domains/1/endpoints?endpoint=new");

    await screen.findByRole("table", { name: "エンドポイント一覧" });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("link", { name: "/users/{id}" }));
    const panel = await screen.findByRole("complementary", { name: "エンドポイント" });
    expect(await within(panel).findByText("/users/{id}")).toBeInTheDocument();
    expect(within(panel).queryByRole("textbox", { name: /パス/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "保存" })).not.toBeInTheDocument();
  });

  it("J で一覧の次のエンドポイントへ移り、移った後は入力欄へフォーカスを移さない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({}), endpoint({ id: 2, path: "/orders" })]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockImplementation(async (id) => ({
      ...endpoint(id === 2 ? { id: 2, path: "/orders" } : {}),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    }));
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    expect(await within(panel).findByRole("textbox", { name: /パス/ })).toHaveValue("/users/{id}");
    // 一覧の行の数を待つ（前後の項目は表示中のページから決める）
    await screen.findByRole("link", { name: /\/orders を編集$/ });
    within(panel).getByRole("button", { name: "閉じる" }).focus();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "j", code: "KeyJ" });
    await waitFor(() =>
      expect(within(panel).getByRole("textbox", { name: /パス/ })).toHaveValue("/orders"),
    );
    expect(within(panel).getByRole("heading", { name: /^[A-Z]+ \// })).toHaveFocus();
    expect(within(panel).getByRole("button", { name: "次の項目" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("保存中に次のエンドポイントへ移ったら、前の保存の待ちと結果を今のパネルに反映しない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({}), endpoint({ id: 2, path: "/orders" })]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockImplementation(async (id) => ({
      ...endpoint(id === 2 ? { id: 2, path: "/orders" } : {}),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    }));
    let finishSave: () => void = () => {};
    vi.mocked(endpointApi.updateEndpointApi).mockImplementation(
      () =>
        new Promise(
          (resolve) =>
            (finishSave = () =>
              resolve({
                ...endpoint({ version: 2 }),
                domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
              })),
        ),
    );
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    await screen.findByRole("link", { name: /\/orders を編集$/ });
    expect(await within(panel).findByRole("textbox", { name: /パス/ })).toHaveValue("/users/{id}");
    const save = within(panel).getByRole("button", { name: "保存" });
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(endpointApi.updateEndpointApi).toHaveBeenCalledTimes(1));

    fireEvent.keyDown(save, { key: "j", code: "KeyJ" });
    await waitFor(() =>
      expect(within(panel).getByRole("textbox", { name: /パス/ })).toHaveValue("/orders"),
    );
    // 前のエンドポイントの保存中も、今のエンドポイントは保存できる
    expect(within(panel).getByRole("button", { name: "保存" })).not.toHaveAttribute("aria-busy");
    await act(async () => finishSave());
    // 前のエンドポイントの保存が終わっても、今のパネルは閉じない
    expect(panel).toBeInTheDocument();
  });

  it("競合の後に別のエンドポイントへ移って戻ったら、上書き保存の表示を持ち越さない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({}), endpoint({ id: 2, path: "/orders" })]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockImplementation(async (id) => ({
      ...endpoint(id === 2 ? { id: 2, path: "/orders" } : {}),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    }));
    vi.mocked(endpointApi.updateEndpointApi).mockRejectedValue(
      new ApiError(409, { code: ENDPOINT_CONFLICT.VERSION }, "競合"),
    );
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    await screen.findByRole("link", { name: /\/orders を編集$/ });
    await within(panel).findByRole("textbox", { name: /パス/ });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));
    const overwrite = await within(panel).findByRole("button", { name: "上書き保存" });

    fireEvent.keyDown(overwrite, { key: "j", code: "KeyJ" });
    await waitFor(() =>
      expect(within(panel).getByRole("textbox", { name: /パス/ })).toHaveValue("/orders"),
    );
    fireEvent.keyDown(document.body, { key: "k", code: "KeyK" });
    await waitFor(() =>
      expect(within(panel).getByRole("textbox", { name: /パス/ })).toHaveValue("/users/{id}"),
    );
    expect(within(panel).getByRole("button", { name: "保存" })).toBeInTheDocument();
  });

  it("競合の後の取り直しの間に別のエンドポイントへ移ったら、移った先を上書き保存にしない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({}), endpoint({ id: 2, path: "/orders" })]),
    );
    const detail = (id: number) => ({
      ...endpoint(id === 2 ? { id: 2, path: "/orders" } : {}),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    let finishReload: () => void = () => {};
    let calls = 0;
    vi.mocked(endpointApi.fetchEndpointApi).mockImplementation((id) => {
      calls += 1;
      // 2 回目は競合の後の取り直し。移った後に終わらせる
      if (id === 1 && calls === 2) {
        return new Promise((resolve) => (finishReload = () => resolve(detail(1))));
      }
      return Promise.resolve(detail(id));
    });
    vi.mocked(endpointApi.updateEndpointApi).mockRejectedValue(
      new ApiError(409, { code: ENDPOINT_CONFLICT.VERSION }, "競合"),
    );
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    await screen.findByRole("link", { name: /\/orders を編集$/ });
    await within(panel).findByRole("textbox", { name: /パス/ });
    const save = within(panel).getByRole("button", { name: "保存" });
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(calls).toBe(2));

    fireEvent.keyDown(save, { key: "j", code: "KeyJ" });
    await waitFor(() =>
      expect(within(panel).getByRole("textbox", { name: /パス/ })).toHaveValue("/orders"),
    );
    await act(async () => finishReload());
    expect(within(panel).getByRole("button", { name: "保存" })).toBeInTheDocument();
  });

  it("version の競合では最新のバージョンを取り直し、入力を残したまま最新の version で再送できる", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([endpoint({})]));
    const detail = (version: number) => ({
      ...endpoint({ version }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    vi.mocked(endpointApi.fetchEndpointApi)
      .mockResolvedValueOnce(detail(1))
      .mockResolvedValue(detail(2));
    vi.mocked(endpointApi.updateEndpointApi)
      .mockRejectedValueOnce(
        new ApiError(409, { code: "version" }, "他のユーザーによって更新されました。"),
      )
      .mockResolvedValue(detail(3));
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    const description = await within(panel).findByRole("textbox", { name: "説明" });
    fireEvent.change(description, { target: { value: "自分の変更" } });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "他のユーザーが先に更新しました",
    );
    expect(description).toHaveValue("自分の変更");
    expect(within(panel).getByRole("button", { name: "最新の内容を読み込む" })).toBeInTheDocument();

    expect(within(panel).getByRole("alert")).toHaveTextContent(
      "もう一度保存すると、あなたの入力で最新のバージョンを上書きします。",
    );
    fireEvent.click(within(panel).getByRole("button", { name: "上書き保存" }));
    await waitFor(() =>
      expect(endpointApi.updateEndpointApi).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({ description: "自分の変更", version: 2 }),
      ),
    );
  });

  it("競合のあとの取り直しに失敗しても入力を残し、フォーム内に理由を示す", async () => {
    loginAs(false);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([endpoint({})]));
    vi.mocked(endpointApi.fetchEndpointApi)
      .mockResolvedValueOnce({
        ...endpoint({ version: 1 }),
        domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
      })
      .mockRejectedValue(new Error("接続できません"));
    vi.mocked(endpointApi.updateEndpointApi).mockRejectedValue(
      new ApiError(409, { code: "version" }, "他のユーザーによって更新されました。"),
    );
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    const description = await within(panel).findByRole("textbox", { name: "説明" });
    fireEvent.change(description, { target: { value: "自分の変更" } });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "最新のバージョンを取得できませんでした",
    );
    expect(within(panel).getByRole("textbox", { name: "説明" })).toHaveValue("自分の変更");
  });

  it("別のドメインのエンドポイントは編集させない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([]));
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({ id: 7, domainId: 2 }),
      domain: { id: 2, name: "別", url: "", deleted: false },
    });
    renderAt("/domains/1/endpoints?endpoint=7");
    const panel = await screen.findByRole("complementary", { name: "エンドポイント" });
    expect(await within(panel).findByText("エンドポイントが見つかりません。")).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "保存" })).not.toBeInTheDocument();
  });

  it("管理者は確認してから削除し、削除済みも表示して復元できる", async () => {
    loginAs(true);
    vi.mocked(endpointApi.fetchEndpointsApi).mockImplementation(
      async (_domainId, _params, filter) =>
        listResponse([
          endpoint({}),
          ...(filter?.deleted === "include"
            ? [endpoint({ id: 9, path: "/old", deleted: true })]
            : []),
        ]),
    );
    vi.mocked(endpointApi.deleteEndpointApi).mockResolvedValue({ success: true, id: 1 });
    vi.mocked(endpointApi.restoreEndpointApi).mockResolvedValue({
      ...endpoint({ id: 9 }),
      domain: { id: 1, name: "対象", url: "", deleted: false },
    });
    renderAt("/domains/1/endpoints");

    await openRowMenu("GET https://app.example.com/users/{id}");
    fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    await answerConfirm(
      "エンドポイント「GET https://app.example.com/users/{id}」を削除してもよろしいですか？",
      "confirm",
    );
    await waitFor(() => expect(endpointApi.deleteEndpointApi).toHaveBeenCalledWith(1));

    fireEvent.click(screen.getByRole("switch", { name: "削除済みも表示" }));
    const deletedRow = (await screen.findByText("/old")).closest("tr") as HTMLElement;
    expect(within(deletedRow).getByText("削除済み")).toBeInTheDocument();
    // 削除済みの行のパスは、見るだけのパネルを開くリンクにする。削除済みも表示しているときも、追加とインポートは使える
    expect(within(deletedRow).getByRole("link", { name: "/old" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "エンドポイントを追加" })).not.toHaveAttribute(
      "aria-disabled",
    );
    expect(screen.getByRole("link", { name: "インポート" })).toBeInTheDocument();

    await openRowMenu("GET https://app.example.com/old");
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["復元"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "復元" }));
    await waitFor(() => expect(endpointApi.restoreEndpointApi).toHaveBeenCalledWith(9));

    // 削除日時の列は削除済みも表示しているときだけある。オフにすると、その並びは既定に戻す
    fireEvent.click(screen.getByRole("button", { name: "削除日時" }));
    await waitFor(() => expect(window.location.search).toContain("sort=deletedAt"));
    fireEvent.click(screen.getByRole("switch", { name: "削除済みも表示" }));
    await waitFor(() => expect(window.location.search).not.toContain("sort="));
    expect(screen.queryByRole("columnheader", { name: /削除日時/ })).not.toBeInTheDocument();
  });

  it("以前の削除済みの表示の URL は削除済みも表示に読み替え、削除済みのエンドポイントのパネルは見るだけにし、パネルから復元すると編集できる", async () => {
    loginAs(true);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({ id: 9, path: "/old", deleted: true })]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({ id: 9, path: "/old", deleted: true }),
      domain: { id: 1, name: "対象", url: "", deleted: false },
    });
    renderAt("/domains/1/endpoints?view=deleted&endpoint=9");

    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "削除済みも表示" })).toBeChecked(),
    );
    await waitFor(() => expect(window.location.search).not.toContain("view="));
    // 書き換える前の URL でも削除済みを含めて取得する
    for (const [, , filter] of vi.mocked(endpointApi.fetchEndpointsApi).mock.calls) {
      expect(filter).toEqual({ deleted: "include" });
    }
    // 削除済みでも、パネルの名前はメソッドとパスにする
    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    expect(within(panel).getByText(/このエンドポイントは削除済みです/)).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "保存" })).not.toBeInTheDocument();

    // パネルから復元すると、そのまま編集できる
    vi.mocked(endpointApi.restoreEndpointApi).mockResolvedValue({
      ...endpoint({ id: 9, path: "/old" }),
      domain: { id: 1, name: "対象", url: "", deleted: false },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "復元" }));
    await waitFor(() => expect(endpointApi.restoreEndpointApi).toHaveBeenCalledWith(9));
    expect(await screen.findByRole("complementary", { name: /^[A-Z]+ \// })).toBeInTheDocument();
  });

  it("管理者以外には削除済みのエンドポイントのパネルに復元のボタンを出さない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([]));
    vi.mocked(endpointApi.fetchEndpointApi).mockResolvedValue({
      ...endpoint({ id: 9, path: "/old", deleted: true }),
      domain: { id: 1, name: "対象", url: "", deleted: false },
    });
    renderAt("/domains/1/endpoints?endpoint=9");

    const panel = await screen.findByRole("complementary", { name: "エンドポイント" });
    expect(await within(panel).findByText(/管理者が復元すると編集できます/)).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "復元" })).not.toBeInTheDocument();
  });

  it("J で移った先の削除済みのパネルから復元すると、復元のボタンの代わりに最初の入力欄へフォーカスを移す", async () => {
    loginAs(true);
    // 一覧を取得した後に、別の画面で 2 件目が削除された
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(
      listResponse([endpoint({}), endpoint({ id: 2, path: "/orders" })]),
    );
    vi.mocked(endpointApi.fetchEndpointApi).mockImplementation(async (id) => ({
      ...endpoint(id === 2 ? { id: 2, path: "/orders", deleted: true } : {}),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    }));
    vi.mocked(endpointApi.restoreEndpointApi).mockResolvedValue({
      ...endpoint({ id: 2, path: "/orders" }),
      domain: { id: 1, name: "対象", url: "https://app.example.com/", deleted: false },
    });
    renderAt("/domains/1/endpoints?endpoint=1");

    const panel = await screen.findByRole("complementary", { name: /^[A-Z]+ \// });
    await within(panel).findByRole("textbox", { name: /パス/ });
    await screen.findByRole("link", { name: /\/orders を編集$/ });
    within(panel).getByRole("button", { name: "閉じる" }).focus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "j", code: "KeyJ" });

    const restore = await within(panel).findByRole("button", { name: "復元" });
    restore.focus();
    fireEvent.click(restore);
    await waitFor(() =>
      expect(within(panel).getByRole("button", { name: /^メソッド/ })).toHaveFocus(),
    );
  });

  it("削除済みのドメインでは、管理者が削除済みも表示の URL を開いても削除済みを取得しない", async () => {
    loginAs(true);
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
      ...(await domainApi.fetchDomainApi(1)),
      deleted: true,
      deletedAt: "2026-09-02T00:00:00.000Z",
    });
    vi.mocked(endpointApi.fetchEndpointsApi).mockResolvedValue(listResponse([endpoint({})]));
    renderAt("/domains/1/endpoints?deleted=include");

    await screen.findByRole("table", { name: "エンドポイント一覧" });
    expect(screen.queryByRole("switch", { name: "削除済みも表示" })).not.toBeInTheDocument();
    expect(endpointApi.fetchEndpointsApi).toHaveBeenCalled();
    for (const [, , filter] of vi.mocked(endpointApi.fetchEndpointsApi).mock.calls) {
      expect(filter).toEqual({ deleted: undefined });
    }
  });
});

describe("EndpointImportPage", () => {
  const openApi = `openapi: 3.0.0
info: { title: t, version: "1" }
servers:
  - url: https://app.example.com
paths:
  /users/{id}:
    get: { summary: 既存 }
  /login:
    post: { summary: ログイン }
`;

  it("プレビューは列の値で並べられ、並べた後の編集では行を動かさない", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([]);
    renderAt("/domains/1/endpoints/import");
    fireEvent.change(await screen.findByLabelText("貼り付け"), { target: { value: openApi } });
    fireEvent.click(screen.getByRole("button", { name: "読み込む" }));
    const table = await screen.findByRole("table", { name: "インポートのプレビュー" });
    const pathOrder = () =>
      within(table)
        .getAllByRole("textbox", { name: /^パス（/ })
        .map((input) => input.getAttribute("aria-label"));
    expect(pathOrder()).toEqual(["パス（1件目）", "パス（2件目）"]);

    fireEvent.click(within(table).getByRole("button", { name: "パス" }));
    expect(pathOrder()).toEqual(["パス（2件目）", "パス（1件目）"]);

    // 入力中に行が入れ替わらないよう、並べ直すのは見出しを押したときだけ
    fireEvent.change(screen.getByRole("textbox", { name: "パス（2件目）" }), {
      target: { value: "/zzz" },
    });
    expect(pathOrder()).toEqual(["パス（2件目）", "パス（1件目）"]);
  });

  it("OpenAPI を読み込み、登録済みと重複する行は選べず、新規だけを登録する", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([
      {
        id: 1,
        label: "GET /users/{id}",
        method: "GET",
        origin: "",
        path: "/users/{id}",
        split: false,
      },
    ]);
    vi.mocked(endpointApi.importEndpointsApi).mockResolvedValue({ created: 1, skipped: 1 });
    renderAt("/domains/1/endpoints/import");

    fireEvent.change(await screen.findByLabelText("貼り付け"), { target: { value: openApi } });
    expect(screen.getByRole("combobox", { name: "形式" })).toHaveDisplayValue(
      "自動判定（OpenAPI 3.x / Swagger 2.0）",
    );
    fireEvent.click(screen.getByRole("button", { name: "読み込む" }));

    const table = await screen.findByRole("table", { name: "インポートのプレビュー" });
    const existingRow = within(table)
      .getAllByRole("row")
      .find((row) => within(row).queryByDisplayValue("既存")) as HTMLElement;
    // ドメインの URL と同じオリジンは空として扱うので、既存の行と重なる
    expect(within(existingRow).getByText("登録済みと重複")).toBeInTheDocument();
    expect(within(existingRow).getByRole("checkbox", { name: /を選択$/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "1件を登録" }));
    await waitFor(() =>
      expect(endpointApi.importEndpointsApi).toHaveBeenCalledWith(1, [
        {
          origin: "",
          method: "POST",
          path: "/login",
          description: "ログイン",
          parameters: [],
          source: "openapi",
        },
      ]),
    );
    // 送信後に他のユーザーが同じものを登録していた分は、サーバーが除外した件数として示す
    expect(await screen.findByRole("region", { name: "インポートの結果" })).toHaveTextContent(
      /登録済みのため除外\s*1件/,
    );
    expect(await screen.findByRole("link", { name: "エンドポイントへ" })).toHaveAttribute(
      "href",
      "/domains/1/endpoints",
    );
  });

  it("読み取りで除外した件数を理由ごとに示す", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    renderAt("/domains/1/endpoints/import");
    const har = JSON.stringify({
      log: {
        entries: [
          { request: { method: "GET", url: "https://app.example.com/api" }, response: {} },
          { request: { method: "GET", url: "https://app.example.com/a.css" }, response: {} },
        ],
      },
    });
    fireEvent.change(await screen.findByLabelText("貼り付け"), { target: { value: har } });
    fireEvent.click(screen.getByRole("button", { name: "読み込む" }));
    expect(await screen.findByText("読み取りで除外: 静的リソース 1件")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "1件目 GET /api を選択" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "1件目 GET /api を選択" }));
    vi.mocked(endpointApi.importEndpointsApi).mockResolvedValue({ created: 1, skipped: 0 });
    fireEvent.click(screen.getByRole("button", { name: "1件を登録" }));
    expect(await screen.findByRole("region", { name: "インポートの結果" })).toHaveTextContent(
      /読み取りで除外\s*静的リソース 1件/,
    );
  });

  it("読み取れない内容は理由を示し、入力を残す", async () => {
    loginAs(false);
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderAt("/domains/1/endpoints/import");

    fireEvent.change(await screen.findByLabelText("貼り付け"), {
      target: { value: '{"log": {"entries": 1}}' },
    });
    fireEvent.click(screen.getByRole("button", { name: "読み込む" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("HAR として読み取れません");
    expect(screen.getByLabelText("貼り付け")).toHaveValue('{"log": {"entries": 1}}');
    expect(console.error).toHaveBeenCalled();
  });
});
