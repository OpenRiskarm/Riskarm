// @vitest-environment jsdom

import type { TestItemDetailResponse, TestItemListItem } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Link, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { domainsKeys } from "../../shared/api/query-keys";
import { toast } from "../../shared/components/toast";
import { createTestQueryClient, listResponse, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as authzApi from "../authz/api";
import * as domainApi from "../domains/api";
import * as endpointApi from "../endpoints/api";
import * as flowApi from "../flows/api";
import * as templateApi from "../templates/api";
import * as testItemsApi from "../test-items/api";
import * as findingApi from "./api";
import { FindingAddPage } from "./pages/finding-add-page";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("../domains/api", () => ({
  fetchDomainApi: vi.fn(),
  fetchDomainsApi: vi.fn(),
  fetchDomainOptionsApi: vi.fn().mockResolvedValue([]),
}));

vi.mock("./api", () => ({
  fetchFindingsApi: vi.fn(),
  fetchDomainFindingsApi: vi.fn(),
  fetchFindingApi: vi.fn(),
  createFindingApi: vi.fn(),
  updateFindingApi: vi.fn(),
}));

vi.mock("../endpoints/api", () => ({ fetchEndpointOptionsApi: vi.fn().mockResolvedValue([]) }));

vi.mock("../flows/api", () => ({ fetchFlowsApi: vi.fn() }));

vi.mock("../authz/api", () => ({
  fetchRolesApi: vi.fn().mockResolvedValue([]),
  fetchAuthzMatrixApi: vi.fn(),
}));

vi.mock("../test-items/api", () => ({
  fetchDomainTestItemsApi: vi.fn(),
  fetchTestItemApi: vi.fn(),
}));

vi.mock("../perspectives/api", () => ({
  fetchPerspectiveOptionsApi: vi.fn().mockResolvedValue([{ id: 5, label: "XSS" }]),
}));

vi.mock("../templates/api", () => ({
  fetchTemplateApi: vi.fn(),
  fetchTemplateOptionsApi: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../shared/components/toast", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const searchEndpoint = {
  id: 2,
  label: "GET https://example.com/search",
  method: "GET",
  origin: "",
  path: "/search",
  split: false,
};

const renderAddPage = (route = "/domains/10/findings/add") =>
  renderWithProviders(
    <Routes>
      <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
      <Route path="/findings/:id" element={<div>Finding Detail 99</div>} />
    </Routes>,
    { route },
  );

async function openLinksDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "紐づけを編集" }));
  return screen.findByRole("dialog", { name: "紐づけを編集" });
}

describe("FindingAddPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "diagnoser", isAdmin: false },
    });
    vi.mocked(testItemsApi.fetchDomainTestItemsApi).mockResolvedValue(
      listResponse([
        {
          id: 1,
          perspectiveId: 5,
          endpointId: 2,
          result: "UNDETERMINED",
          deleted: false,
          endpoint: searchEndpoint,
          perspective: { title: "XSS", category: "", sortOrder: 1 },
        } as unknown as TestItemListItem,
      ]),
    );
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([]);
    vi.mocked(authzApi.fetchAuthzMatrixApi).mockResolvedValue({
      roles: [{ id: 7, name: "一般", sortOrder: 1 }],
      endpoints: [searchEndpoint],
      cells: [],
      splitEndpointIds: [],
      findings: [],
    });
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
      id: 10,
      name: "example.com",
      description: "",
      url: "https://example.com",
      startDate: "2026-09-01",
      endDate: "2026-09-30",
      surveyItems: [],
      attributeIds: [],
      createdAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
      deletedAt: null,
    });
  });

  it("renders page title and domain info", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
      </Routes>,
      { route: "/domains/10/findings/add" },
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Findingの作成" })).toBeInTheDocument();
      expect(screen.getByText("example.com")).toBeInTheDocument();
    });

    expect(screen.getByLabelText("タイトル")).toBeInTheDocument();
    // パンくずは Finding の詳細画面と同じ「ドメイン > ドメイン名 > Finding」の階層から始める
    const crumbs = within(screen.getByRole("navigation", { name: "パンくずリスト" }));
    expect(crumbs.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/domains",
      "/domains/10",
      "/domains/10/findings",
    ]);
  });

  it.each([
    ["?testItemId=1", "/domains/10/tests?test=1"],
    ["?endpointId=2&roleId=7", "/domains/10/authz?endpoint=2&role=7"],
    ["?endpointId=2&roleId=7&target=OTHER", "/domains/10/authz?endpoint=2&role=7&target=OTHER"],
    ["?endpointId=2", "/domains/10/authz"],
    ["", "/domains/10/findings"],
  ])("キャンセルで作成元（%s）へ戻る", async (query, href) => {
    vi.mocked(testItemsApi.fetchTestItemApi).mockRejectedValue(
      new ApiError(404, { error: "診断項目が見つかりません" }, "診断項目が見つかりません"),
    );
    renderAddPage(`/domains/10/findings/add${query}`);

    expect(await screen.findByRole("link", { name: "キャンセル" })).toHaveAttribute("href", href);
  });

  it("右の列に作成後の進捗・担当者・レビュアーを示す", async () => {
    renderAddPage();

    const info = await screen.findByRole("complementary", { name: "Findingの情報" });
    expect(within(info).getByText("未着手")).toHaveAttribute("aria-current", "step");
    expect(within(info).getByText("diagnoser")).toBeInTheDocument();
    expect(within(info).getByText("未割当")).toBeInTheDocument();
  });

  it("submits new finding successfully and navigates", async () => {
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({
      id: 99,
      title: "SQLインジェクション",
      domainId: 10,
      assignedUserId: 1,
      reviewerUserId: null,
      status: "NOT_STARTED",
      notFound: false,
      severity: "高",
      feasibility: "高",
      riskLevel: "緊急",
      severityReason: "",
      feasibilityReason: "",
      testItems: [],
      flows: [],
      locations: [],
      description: "",
      reproductionSteps: [],
      solutions: "",
      otherRemarks: "",
      references: [],
      version: 1,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
      deletedAt: null,
    });

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
        <Route path="/findings/:id" element={<div>Finding Detail 99</div>} />
      </Routes>,
      { route: "/domains/10/findings/add" },
    );

    await waitFor(() => {
      expect(screen.getByLabelText("タイトル")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "SQLインジェクション" },
    });

    const submitBtn = screen.getByRole("button", { name: "Findingを作成" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(findingApi.createFindingApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          title: "SQLインジェクション",
        }),
      );
      expect(toast.success).toHaveBeenCalledWith("Findingを作成しました");
    });
  });

  it("診断項目から Finding を作成するときは、テンプレートと診断項目の紐づけを入れた状態で開いて登録する", async () => {
    vi.mocked(testItemsApi.fetchTestItemApi).mockResolvedValue({
      id: 1,
      domainId: 10,
      endpointId: 2,
      perspectiveId: 5,
      deleted: false,
      endpoint: { ...searchEndpoint, deleted: false },
      perspective: { id: 5, title: "XSS" },
    } as unknown as TestItemDetailResponse);
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({
      id: 3,
      title: "反射型XSS",
      notFound: false,
      severity: "中",
      feasibility: "高",
      riskLevel: "高",
      severityReason: "",
      feasibilityReason: "",
      description: "入力値がエスケープされずに出力される。",
      reproductionSteps: ["検索欄に入力する"],
      solutions: "",
      otherRemarks: "",
      references: [],
      category: "",
      attributeIds: [],
      deleted: false,
      deletedAt: null,
    });
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([
      {
        id: 2,
        label: "GET https://example.com/search",
        method: "GET",
        origin: "",
        path: "/search",
        split: false,
      },
    ]);
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({ id: 99 } as findingApi.Finding);

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
        <Route path="/findings/:id" element={<div>Finding Detail 99</div>} />
      </Routes>,
      { route: "/domains/10/findings/add?templateId=3&testItemId=1" },
    );

    expect(await screen.findByLabelText("タイトル")).toHaveValue("反射型XSS");
    expect(screen.getByRole("link", { name: "XSS × GET /search" })).toBeInTheDocument();
    expect(templateApi.fetchTemplateApi).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));

    await waitFor(() =>
      expect(findingApi.createFindingApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          title: "反射型XSS",
          severity: "中",
          reproductionSteps: ["検索欄に入力する"],
          locations: [{ endpointId: 2, parameter: "", roleId: null, target: "OWN" }],
          testItemIds: [1],
        }),
      ),
    );
  });

  it("遷移フローの診断項目から Finding を作成するときは、診断項目とその遷移フローを紐づけて登録する", async () => {
    vi.mocked(testItemsApi.fetchTestItemApi).mockResolvedValue({
      id: 6,
      domainId: 10,
      endpointId: null,
      flowId: 4,
      perspectiveId: 8,
      deleted: false,
      endpoint: null,
      flow: { id: 4, name: "購入", deleted: false },
      perspective: { id: 8, title: "手順飛ばし" },
    } as unknown as TestItemDetailResponse);
    vi.mocked(flowApi.fetchFlowsApi).mockResolvedValue([
      {
        id: 4,
        domainId: 10,
        name: "購入",
        version: 1,
        deleted: false,
        deletedAt: null,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-01T00:00:00.000Z",
      },
    ]);
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({ id: 99 } as findingApi.Finding);

    renderAddPage("/domains/10/findings/add?testItemId=6");

    expect(await screen.findByRole("link", { name: "手順飛ばし × 購入" })).toBeInTheDocument();
    expect(screen.queryByText(/診断項目は紐づけていません/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "手順飛ばし" } });
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));

    await waitFor(() =>
      expect(findingApi.createFindingApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ locations: [], testItemIds: [6], flowIds: [4] }),
      ),
    );
  });

  it("作成元のテンプレートが削除済みなら知らせ、テンプレート無しで認可のセルの発生箇所（ロール付き）だけ入れる", async () => {
    vi.mocked(authzApi.fetchRolesApi).mockResolvedValue([{ id: 7, name: "一般", sortOrder: 0 }]);
    vi.mocked(templateApi.fetchTemplateApi).mockRejectedValue(
      new ApiError(404, { error: "テンプレートが見つかりません" }, "テンプレートが見つかりません"),
    );
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([
      {
        id: 2,
        label: "GET https://example.com/search",
        method: "GET",
        origin: "",
        path: "/search",
        split: false,
      },
    ]);
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({ id: 99 } as findingApi.Finding);
    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
        <Route path="/findings/:id" element={<div>Finding Detail 99</div>} />
      </Routes>,
      { route: "/domains/10/findings/add?templateId=3&endpointId=2&roleId=7" },
    );

    expect(await screen.findByText(/テンプレートが見つからない/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "手入力" } });
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));
    await waitFor(() =>
      expect(findingApi.createFindingApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          locations: [{ endpointId: 2, parameter: "", roleId: 7, target: "OWN" }],
          testItemIds: [],
        }),
      ),
    );
  });

  it("作成元の診断項目が見つからなければ知らせ、紐づけずに登録する", async () => {
    vi.mocked(testItemsApi.fetchTestItemApi).mockRejectedValue(
      new ApiError(404, { error: "診断項目が見つかりません" }, "診断項目が見つかりません"),
    );
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({ id: 99 } as findingApi.Finding);
    renderAddPage("/domains/10/findings/add?testItemId=1");

    expect(await screen.findByText(/作成元の診断項目が見つからない/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "手入力" } });
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));
    await waitFor(() =>
      expect(findingApi.createFindingApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ title: "手入力", locations: [], testItemIds: [] }),
      ),
    );
  });

  it("入力を下書きとして自動保存し、登録に成功したら消す", async () => {
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({ id: 99 } as findingApi.Finding);
    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
        <Route path="/findings/:id" element={<div>Finding Detail 99</div>} />
      </Routes>,
      { route: "/domains/10/findings/add" },
    );

    fireEvent.change(await screen.findByLabelText("タイトル"), {
      target: { value: "書きかけ" },
    });
    // 下書きは入力から 1 秒後に保存する
    await waitFor(() =>
      expect(localStorage.getItem("riskarm:draft:v3:1:finding:new:10")).toContain("書きかけ"),
    );
    expect(screen.getByText(/下書き保存済み/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));
    await screen.findByText("Finding Detail 99");
    expect(localStorage.getItem("riskarm:draft:v3:1:finding:new:10")).toBeNull();
  });

  it("前回の下書きを復元できる", async () => {
    localStorage.setItem(
      "riskarm:draft:v3:1:finding:new:10",
      JSON.stringify({
        savedAt: "2026-09-24T01:00:00.000Z",
        values: { title: "前回の下書き", description: "途中の説明" },
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
      </Routes>,
      { route: "/domains/10/findings/add" },
    );

    const banner = await screen.findByRole("region", { name: "未保存の下書き" });
    expect(screen.getByLabelText("タイトル")).toHaveValue("");
    fireEvent.click(within(banner).getByRole("button", { name: "復元" }));

    expect(screen.getByLabelText("タイトル")).toHaveValue("前回の下書き");
    expect(await screen.findByRole("textbox", { name: "説明" })).toHaveTextContent("途中の説明");
    expect(screen.queryByRole("region", { name: "未保存の下書き" })).not.toBeInTheDocument();
  });

  it("別のドメインの登録画面へ移ると、入力を持ち越さずそのドメインの下書きを提案する", async () => {
    localStorage.setItem(
      "riskarm:draft:v3:1:finding:new:11",
      JSON.stringify({ savedAt: "2026-09-24T01:00:00.000Z", values: { title: "11の下書き" } }),
    );
    // 移動先のドメインが取得済みだと読み込み中の表示を挟まず、フォームが使い回される
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(domainsKeys.detail(11), {
      ...(await domainApi.fetchDomainApi(10)),
      id: 11,
    });
    renderWithProviders(
      <Routes>
        <Route
          path="/domains/:domainId/findings/add"
          element={
            <>
              <Link to="/domains/11/findings/add">次のドメイン</Link>
              <FindingAddPage />
            </>
          }
        />
      </Routes>,
      { route: "/domains/10/findings/add", queryClient },
    );
    fireEvent.change(await screen.findByLabelText("タイトル"), {
      target: { value: "10の入力" },
    });

    fireEvent.click(screen.getByRole("link", { name: "次のドメイン" }));
    expect(await screen.findByRole("region", { name: "未保存の下書き" })).toBeInTheDocument();
    expect(screen.getByLabelText("タイトル")).toHaveValue("");
  });

  it("displays error message when target domain is not found", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockRejectedValue(
      new ApiError(
        404,
        { error: "診断対象ドメインが見つかりません" },
        "診断対象ドメインが見つかりません",
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
      </Routes>,
      { route: "/domains/999/findings/add" },
    );

    expect(await screen.findByText("対象ドメインが見つかりません。")).toBeInTheDocument();
  });

  it("対象ドメインの取得に失敗したら、見つからない扱いにせずエラー内容を示す", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockRejectedValue(new Error("サーバーに接続できません"));

    renderWithProviders(
      <Routes>
        <Route path="/domains/:domainId/findings/add" element={<FindingAddPage />} />
      </Routes>,
      { route: "/domains/1/findings/add" },
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに接続できません");
  });

  it("作成画面で紐づけた診断項目と、そのエンドポイントの発生箇所を登録する", async () => {
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([searchEndpoint]);
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({ id: 99 } as findingApi.Finding);
    renderAddPage();
    fireEvent.change(await screen.findByLabelText("タイトル"), { target: { value: "XSS" } });

    const dialog = await openLinksDialog();
    fireEvent.click(
      await within(dialog).findByRole("checkbox", { name: "XSS GET /search を選択" }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));

    await waitFor(() =>
      expect(findingApi.createFindingApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          locations: [{ endpointId: 2, parameter: "", roleId: null, target: "OWN" }],
          testItemIds: [1],
        }),
      ),
    );
  });

  it("紐づけた診断項目が削除されて作成できないときは、その項目を削除済みとして示し、入力を保ったまま外して作成できる", async () => {
    vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([searchEndpoint]);
    vi.mocked(findingApi.createFindingApi)
      .mockRejectedValueOnce(
        new ApiError(
          400,
          { error: "紐づける診断項目が見つかりません", testItemIds: [1] },
          "紐づける診断項目が見つかりません",
        ),
      )
      .mockResolvedValueOnce({ id: 99 } as findingApi.Finding);
    renderAddPage();
    fireEvent.change(await screen.findByLabelText("タイトル"), { target: { value: "XSS" } });
    let dialog = await openLinksDialog();
    fireEvent.click(
      await within(dialog).findByRole("checkbox", { name: "XSS GET /search を選択" }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("削除された診断項目");
    // フォームが示すので通知はしない
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "XSS × GET /search" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("タイトル")).toHaveValue("XSS");

    // ほかの入力の誤りで送信を止めても、拒まれた項目の警告は残る
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));
    expect(await screen.findByText("タイトルを入力してください")).toBeInTheDocument();
    expect(screen.getByText(/削除された診断項目は紐づけられません/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });

    dialog = await openLinksDialog();
    const deleted = within(dialog).getByRole("group", { name: "削除された診断項目" });
    fireEvent.click(within(deleted).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(screen.queryByText(/削除された診断項目は紐づけられません/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Findingを作成" }));

    await waitFor(() =>
      expect(findingApi.createFindingApi).toHaveBeenLastCalledWith(
        10,
        expect.objectContaining({ title: "XSS", testItemIds: [] }),
      ),
    );
  });

  // Enter による送信（暗黙の送信）は、欄の属するフォームで起きる
  it("紐づけのダイアログの欄は Finding のフォームに属さない", async () => {
    renderAddPage();
    const dialog = await openLinksDialog();
    fireEvent.click(within(dialog).getByRole("tab", { name: "認可" }));
    const cell = await within(dialog).findByRole("checkbox", { name: "GET /search × 一般" });
    expect((cell as HTMLInputElement).form).toBeNull();
  });

  it("テンプレートの選択のダイアログの検索欄は Finding のフォームに属さない", async () => {
    vi.mocked(templateApi.fetchTemplateOptionsApi).mockResolvedValue([
      {
        id: 3,
        label: "反射型XSS",
        category: "",
        attributeIds: [],
        riskLevel: "高",
        notFound: false,
      },
    ]);
    renderAddPage();
    fireEvent.click(await screen.findByRole("button", { name: "テンプレートから挿入" }));
    const dialog = await screen.findByRole("dialog", { name: "テンプレートから挿入" });
    const search = within(dialog).getByRole("searchbox", { name: "テンプレートを検索" });
    expect((search as HTMLInputElement).form).toBeNull();
  });
});
