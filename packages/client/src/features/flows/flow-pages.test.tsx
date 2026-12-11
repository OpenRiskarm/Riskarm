// @vitest-environment jsdom
import type { FlowResponse } from "@riskarm/shared";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { domainDetailRoutes } from "../../app-routes";
import { ApiError } from "../../shared/api/client";
import { authzKeys, endpointsKeys } from "../../shared/api/query-keys";
import { answerConfirm, chooseInCombobox, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as authzApi from "../authz/api";
import * as domainApi from "../domains/api";
import * as endpointApi from "../endpoints/api";
import * as flowApi from "./api";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));
vi.mock("../authz/api", () => ({ fetchRolesApi: vi.fn() }));
vi.mock("../endpoints/api", () => ({ fetchEndpointOptionsApi: vi.fn() }));
vi.mock("./api", () => ({
  fetchFlowsApi: vi.fn(),
  fetchFlowApi: vi.fn(),
  createFlowApi: vi.fn(),
  updateFlowApi: vi.fn(),
  deleteFlowApi: vi.fn(),
  restoreFlowApi: vi.fn(),
  bulkDeleteFlowsApi: vi.fn(),
  bulkRestoreFlowsApi: vi.fn(),
}));

const loginAs = (isAdmin: boolean) =>
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: isAdmin ? "admin" : "member", isAdmin },
  });

const flow = (overrides: Partial<FlowResponse>): FlowResponse => ({
  id: 1,
  domainId: 1,
  name: "購入",
  description: "",
  version: 1,
  deleted: false,
  deletedAt: null,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  steps: [],
  ...overrides,
});

const listItem = ({ description: _d, steps: _s, ...item }: FlowResponse) => item;

const renderAt = (route: string) =>
  renderWithProviders(<Routes>{domainDetailRoutes()}</Routes>, { route });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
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
    { id: 5, label: "POST /orders", method: "POST", origin: "", path: "/orders", split: false },
  ]);
  vi.mocked(authzApi.fetchRolesApi).mockResolvedValue([
    { id: 1, name: "一般利用者", sortOrder: 0 },
  ]);
});

describe("遷移フローのタブ", () => {
  it("管理者以外には操作の列と削除済みも表示を出さない", async () => {
    loginAs(false);
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([listItem(flow({}))]);
    renderAt("/domains/1/flows");

    const table = await screen.findByRole("table", { name: "遷移フロー一覧" });
    await within(table).findByRole("link", { name: "購入" });
    expect(within(table).queryByRole("columnheader", { name: "操作" })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "削除済みも表示" })).not.toBeInTheDocument();
    // 削除は管理者だけができるので、一括削除の選択も出さない
    expect(within(table).queryByRole("checkbox")).not.toBeInTheDocument();
    // 遷移フローの追加は管理者以外にも許されている（サーバーは認証だけを求める）
    expect(screen.getByRole("button", { name: "遷移フローを追加" })).toBeInTheDocument();
  });

  it("名前で検索する", async () => {
    loginAs(false);
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([
      listItem(flow({})),
      listItem(flow({ id: 2, name: "退会" })),
    ]);
    renderAt("/domains/1/flows");

    const table = await screen.findByRole("table", { name: "遷移フロー一覧" });
    await within(table).findByRole("link", { name: "購入" });
    fireEvent.change(within(table).getByRole("searchbox", { name: "名前で検索" }), {
      target: { value: "退" },
    });
    await waitFor(() =>
      expect(within(table).queryByRole("link", { name: "購入" })).not.toBeInTheDocument(),
    );
    expect(within(table).getByRole("link", { name: "退会" })).toBeInTheDocument();
  });

  it("管理者は行を選んでまとめて削除でき、削除済みの行は選べない", async () => {
    loginAs(true);
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([
      listItem(flow({})),
      listItem(flow({ id: 2, name: "退会" })),
      listItem(
        flow({ id: 3, name: "旧手順", deleted: true, deletedAt: "2026-09-02T00:00:00.000Z" }),
      ),
    ]);
    vi.mocked(flowApi.bulkDeleteFlowsApi).mockResolvedValue({ deletedIds: [1, 2] });
    renderAt("/domains/1/flows?deleted=include");

    const table = await screen.findByRole("table", { name: "遷移フロー一覧" });
    await within(table).findByRole("link", { name: "購入" });
    expect(within(table).getByRole("checkbox", { name: "旧手順 を選択" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(within(table).getByRole("checkbox", { name: "このページをすべて選択" }));
    const bar = screen.getByRole("group", { name: "選択した遷移フローの一括操作" });
    expect(within(bar).getByText("2件を選択中")).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole("button", { name: "削除" }));
    await answerConfirm("遷移フロー「購入」「退会」を削除してもよろしいですか？", "confirm");
    await waitFor(() => expect(flowApi.bulkDeleteFlowsApi).toHaveBeenCalledWith([1, 2]));
  });

  it("version の競合の後の上書き保存では、取り直した version を送る", async () => {
    loginAs(false);
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([listItem(flow({}))]);
    vi.mocked(flowApi.fetchFlowApi)
      .mockResolvedValueOnce(flow({ version: 1 }))
      .mockResolvedValue(flow({ version: 2 }));
    vi.mocked(flowApi.updateFlowApi)
      .mockRejectedValueOnce(
        new ApiError(409, { code: "version" }, "他のユーザーによって更新されました。"),
      )
      .mockResolvedValue(flow({ name: "自分の変更", version: 3 }));
    renderAt("/domains/1/flows?flow=1");

    const panel = await screen.findByRole("complementary", { name: "購入" });
    fireEvent.change(await within(panel).findByRole("textbox", { name: /名前/ }), {
      target: { value: "自分の変更" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));

    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "他のユーザーが先に更新しました",
    );
    fireEvent.click(await within(panel).findByRole("button", { name: "上書き保存" }));
    await waitFor(() =>
      expect(flowApi.updateFlowApi).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({ name: "自分の変更", version: 2 }),
      ),
    );
  });

  it("パネルから復元するとフォームを出し、その後に J で移った先では入力欄へフォーカスを移さない", async () => {
    loginAs(true);
    // 一覧を取得した後に、別の画面で 1 件目が削除された
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([
      listItem(flow({})),
      listItem(flow({ id: 2, name: "退会" })),
    ]);
    vi.mocked(flowApi.fetchFlowApi).mockImplementation(async (id) =>
      id === 2 ? flow({ id: 2, name: "退会" }) : flow({ deleted: true }),
    );
    vi.mocked(flowApi.restoreFlowApi).mockResolvedValue(flow({}));
    renderAt("/domains/1/flows?flow=1");

    const panel = await screen.findByRole("complementary", { name: "購入" });
    fireEvent.click(await within(panel).findByRole("button", { name: "復元" }));
    const name = await within(panel).findByRole("textbox", { name: /名前/ });
    await waitFor(() => expect(name).toHaveFocus());

    await screen.findByRole("link", { name: "退会" });
    within(panel).getByRole("button", { name: "閉じる" }).focus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "j", code: "KeyJ" });
    await waitFor(() =>
      expect(within(panel).getByRole("textbox", { name: /名前/ })).toHaveValue("退会"),
    );
    expect(within(panel).getByRole("textbox", { name: /名前/ })).not.toHaveFocus();
  });

  it("ロールの無いドメインでは、ステップのロールの欄を出さない", async () => {
    loginAs(false);
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([]);
    vi.mocked(authzApi.fetchRolesApi).mockResolvedValue([]);
    renderAt("/domains/1/flows?flow=new");

    const panel = await screen.findByRole("complementary", { name: "遷移フローの追加" });
    await within(panel).findByRole("button", { name: /^ステップ 1 エンドポイント/ });
    await waitFor(() => expect(authzApi.fetchRolesApi).toHaveBeenCalled());
    expect(within(panel).queryByRole("button", { name: /^ステップ 1 ロール/ })).toBeNull();
  });

  it("選択肢から消えたエンドポイントとロールは欄の下で知らせ、送らずにその欄へ移る", async () => {
    loginAs(false);
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([listItem(flow({}))]);
    vi.mocked(flowApi.fetchFlowApi).mockResolvedValue(flow({}));
    const { queryClient } = renderAt("/domains/1/flows?flow=1");

    const panel = await screen.findByRole("complementary", { name: "購入" });
    const endpointField = () =>
      within(panel).getByRole("button", { name: /^ステップ 1 エンドポイント/ });
    const roleField = () => within(panel).getByRole("button", { name: /^ステップ 1 ロール/ });
    await waitFor(() => expect(authzApi.fetchRolesApi).toHaveBeenCalled());
    await chooseInCombobox(endpointField(), "orders");
    await waitFor(() =>
      expect(endpointField()).toHaveAccessibleName("ステップ 1 エンドポイント POST /orders"),
    );
    await chooseInCombobox(roleField(), "一般利用者");
    await waitFor(() => expect(roleField()).toHaveAccessibleName("ステップ 1 ロール 一般利用者"));

    // 選んだ後に、別の人がロールを削除した
    vi.mocked(authzApi.fetchRolesApi).mockResolvedValue([]);
    await act(() => queryClient.invalidateQueries({ queryKey: authzKeys.roles(1) }));
    expect(
      await within(panel).findByText("削除されたロールです。選び直してください"),
    ).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));
    await waitFor(() => expect(roleField()).toHaveFocus());

    // エンドポイントも削除されたら、先にエンドポイントの欄へ移る
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([]);
    await act(() => queryClient.invalidateQueries({ queryKey: endpointsKeys.options(1) }));
    expect(
      await within(panel).findByText("削除されたエンドポイントです。選び直してください"),
    ).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "保存" }));
    await waitFor(() => expect(endpointField()).toHaveFocus());
    expect(flowApi.updateFlowApi).not.toHaveBeenCalled();
  });
});
