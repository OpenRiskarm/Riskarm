// @vitest-environment jsdom
import { zodResolver } from "@hookform/resolvers/zod";
import { FINDING_TEST_ITEM_NOT_FOUND, type TestItemListItem } from "@riskarm/shared";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { toast } from "../../shared/components/toast";
import { listResponse, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as authzApi from "../authz/api";
import * as testItemsApi from "../test-items/api";
import * as findingApi from "./api";
import { FormFindingLinks, SavedFindingLinksSection } from "./components/finding-links-section";
import { type FindingFormInput, findingFormSchema } from "./schema";

vi.mock("../../shared/components/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("./api", () => ({ updateFindingApi: vi.fn() }));
vi.mock("../test-items/api", () => ({ fetchDomainTestItemsApi: vi.fn() }));
vi.mock("../authz/api", () => ({ fetchAuthzMatrixApi: vi.fn() }));
vi.mock("../perspectives/api", () => ({
  fetchPerspectiveOptionsApi: vi.fn().mockResolvedValue([
    { id: 5, label: "XSS" },
    { id: 6, label: "SQLi" },
  ]),
}));
vi.mock("../endpoints/api", () => ({ fetchEndpointOptionsApi: vi.fn().mockResolvedValue([]) }));
vi.mock("../flows/api", () => ({ fetchFlowsApi: vi.fn().mockResolvedValue([]) }));

const endpoint = (id: number) => ({ method: "GET", origin: "", path: `/e${id}` });
const testItem = (id: number, perspectiveId: number, endpointId: number) =>
  ({
    id,
    domainId: 10,
    endpointId,
    flowId: null,
    perspectiveId,
    progress: "NOT_STARTED",
    result: "UNDETERMINED",
    assigneeUserId: null,
    version: 1,
    deleted: false,
    deletedAt: null,
    createdAt: "",
    updatedAt: "",
    domain: { id: 10, name: "example", deleted: false },
    endpoint: endpoint(endpointId),
    perspective: { title: perspectiveId === 5 ? "XSS" : "SQLi", category: "", sortOrder: 1 },
    assignee: null,
  }) as TestItemListItem;
const ALL_TEST_ITEMS = [testItem(1, 5, 1), testItem(2, 5, 2), testItem(3, 6, 1)];

/** サーバーと同じく、診断観点・エンドポイントの条件に合う項目を返す */
function answerTestItems() {
  vi.mocked(testItemsApi.fetchDomainTestItemsApi).mockImplementation(async (_, __, filters) =>
    listResponse(
      ALL_TEST_ITEMS.filter(
        (item) =>
          (filters.perspectiveId === undefined || item.perspectiveId === filters.perspectiveId) &&
          (filters.endpointId === undefined || item.endpointId === filters.endpointId),
      ),
    ),
  );
}

const linked = (id: number, perspectiveId: number, endpointId: number) => ({
  id,
  target: "ENDPOINT" as const,
  endpointId,
  method: "GET",
  path: `/e${endpointId}`,
  perspective: { id: perspectiveId, title: perspectiveId === 5 ? "XSS" : "SQLi" },
  deleted: false,
});

const finding = {
  id: 1,
  title: "XSS",
  domainId: 10,
  assignedUserId: 1,
  deleted: false,
  version: 3,
  testItems: [linked(1, 5, 1)],
  flows: [],
  locations: [
    { endpointId: 1, ...endpoint(1), parameter: "q", role: null },
    { endpointId: 2, ...endpoint(2), parameter: "", role: { id: 20, name: "一般" } },
  ],
} as unknown as findingApi.Finding;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "diagnoser", isAdmin: false },
  });
  answerTestItems();
  vi.mocked(authzApi.fetchAuthzMatrixApi).mockResolvedValue({
    roles: [
      { id: 20, name: "一般", sortOrder: 1 },
      { id: 21, name: "管理者", sortOrder: 2 },
    ],
    endpoints: [1, 2].map((id) => ({ id, ...endpoint(id) })),
    cells: [],
    splitEndpointIds: [],
    findings: [],
  });
});

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "紐づけを編集" }));
  return screen.findByRole("dialog", { name: "紐づけを編集" });
}

describe("SavedFindingLinksSection", () => {
  it("紐づけた診断項目と認可のセルを出す", async () => {
    renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    expect(await screen.findByRole("link", { name: "XSS × GET /e1" })).toHaveAttribute(
      "href",
      "/domains/10/tests?test=1",
    );
    // 認可のセルと同じエンドポイントの診断項目は、紐づけていなければ出さない
    expect(screen.queryByRole("link", { name: "XSS × GET /e2" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "GET /e2 × 一般" })).toHaveAttribute(
      "href",
      "/domains/10/authz?endpoint=2&role=20",
    );
  });

  it("診断観点の違う診断項目を選べ、認可のセルを付けても診断項目は選ばれず、適用で1回に更新する", async () => {
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue(finding);
    renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    const dialog = await openDialog();

    expect(
      await within(dialog).findByRole("checkbox", { name: "XSS GET /e1 を選択" }),
    ).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "XSS GET /e2 を選択" })).not.toBeChecked();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "SQLi GET /e1 を選択" }));

    fireEvent.click(within(dialog).getByRole("tab", { name: "認可" }));
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "GET /e1 × 管理者" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "診断項目" }));
    expect(
      await within(dialog).findByRole("checkbox", { name: "XSS GET /e2 を選択" }),
    ).not.toBeChecked();
    expect(within(dialog).getByRole("list", { name: "変更の内容" })).toHaveTextContent(
      "紐づく診断項目 1件",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));

    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(1, {
        testItemIds: [1, 3],
        flowIds: [],
        // e1 にはロールの無い発生箇所（パラメータ q）があるので加えない
        locations: [
          { endpointId: 1, parameter: "q", roleId: null, target: "OWN" },
          { endpointId: 2, parameter: "", roleId: 20, target: "OWN" },
          { endpointId: 1, parameter: "", roleId: 21, target: "OWN" },
        ],
        version: 3,
      }),
    );
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("認可のセルしか無いエンドポイントの診断項目を選ぶと、ロールの無い発生箇所を加える", async () => {
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue(finding);
    renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    const dialog = await openDialog();

    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "XSS GET /e2 を選択" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));

    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(1, {
        testItemIds: [1, 2],
        flowIds: [],
        locations: [
          { endpointId: 1, parameter: "q", roleId: null, target: "OWN" },
          { endpointId: 2, parameter: "", roleId: 20, target: "OWN" },
          { endpointId: 2, parameter: "", roleId: null, target: "OWN" },
        ],
        version: 3,
      }),
    );
  });

  it("開いた後に Finding を取り直しても、ダイアログを閉じずに開いた時点のバージョンで送る", async () => {
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue(finding);
    const { rerender } = renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    const dialog = await openDialog();

    // ほかの人が紐づけと発生箇所を変えた後の内容
    rerender(
      <SavedFindingLinksSection
        finding={{
          ...finding,
          version: 4,
          testItems: [],
          locations: finding.locations.slice(0, 1),
        }}
      />,
    );
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "XSS GET /e1 を選択" }));
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));

    // 開いた時点のバージョンで送り、取り直した変更を上書きせずに競合（409）にする。
    // e1 のロールの無い発生箇所はパラメータ付きなので残る
    await waitFor(() =>
      expect(findingApi.updateFindingApi).toHaveBeenCalledWith(1, {
        testItemIds: [],
        flowIds: [],
        locations: [
          { endpointId: 1, parameter: "q", roleId: null, target: "OWN" },
          { endpointId: 2, parameter: "", roleId: 20, target: "OWN" },
        ],
        version: 3,
      }),
    );
  });

  it("適用が削除された診断項目で拒まれると、ダイアログで削除済みとして示し、外して適用し直せる", async () => {
    const rejectedWith = (testItemIds: number[]) =>
      new ApiError(
        400,
        { error: FINDING_TEST_ITEM_NOT_FOUND, testItemIds },
        FINDING_TEST_ITEM_NOT_FOUND,
      );
    vi.mocked(findingApi.updateFindingApi)
      .mockRejectedValueOnce(rejectedWith([2]))
      .mockRejectedValueOnce(rejectedWith([3]));
    renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "XSS GET /e2 を選択" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));

    // 通知とダイアログの警告の二重にしない
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("削除された診断項目");
    expect(toast.error).not.toHaveBeenCalled();
    const deleted = within(dialog).getByRole("group", { name: "削除された診断項目" });
    const rejected = within(deleted).getByRole("checkbox", { name: /XSS GET \/e2/ });
    expect(rejected).toBeChecked();
    fireEvent.click(rejected);
    // 外した後も欄に残り、選び直せる
    expect(within(deleted).getByRole("checkbox", { name: /XSS GET \/e2/ })).not.toBeChecked();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    // 外した項目は、選んだときに加えた発生箇所も外れて変更が無くなる
    expect(within(dialog).getByRole("button", { name: "適用" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    // 次の適用で別の項目が拒まれても、前に拒まれて外した項目を欄に残す
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "SQLi GET /e1 を選択" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));
    await waitFor(() =>
      expect(within(deleted).getByRole("checkbox", { name: /SQLi GET \/e1/ })).toBeChecked(),
    );
    expect(within(deleted).getByRole("checkbox", { name: /XSS GET \/e2/ })).not.toBeChecked();
  });

  it("変更が無ければ Esc とキャンセルですぐに閉じる", async () => {
    renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    let dialog = await openDialog();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());

    dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("変更があれば Esc とキャンセルで破棄の確認に変わり、戻ると変更を残し、破棄すると適用せずに閉じる", async () => {
    renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "XSS GET /e2 を選択" }));

    fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("変更を破棄してもよろしいですか？");
    expect(within(dialog).getByRole("button", { name: "戻る" })).toHaveFocus();

    // 確認の間の Esc は [戻る] と同じ。続けて押してもブラウザに閉じさせないよう、Esc の既定の動作を止める
    expect(fireEvent.keyDown(dialog, { key: "Escape" })).toBe(false);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "キャンセル" })).toHaveFocus();
    expect(within(dialog).getByRole("checkbox", { name: "XSS GET /e2 を選択" })).toBeChecked();

    expect(fireEvent.keyDown(dialog, { key: "Escape" })).toBe(false);
    expect(within(dialog).getByRole("alert")).toHaveTextContent("変更を破棄してもよろしいですか？");
    fireEvent.click(within(dialog).getByRole("button", { name: "戻る" }));
    expect(within(dialog).getByRole("button", { name: "キャンセル" })).toHaveFocus();

    fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "破棄して閉じる" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(findingApi.updateFindingApi).not.toHaveBeenCalled();
  });

  it("中の一覧が使った Esc・押し続けたときの Esc・適用の保存中の Esc ではフッターを変えない", async () => {
    vi.mocked(findingApi.updateFindingApi).mockReturnValue(new Promise(() => {}));
    renderWithProviders(<SavedFindingLinksSection finding={finding} />);
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "XSS GET /e2 を選択" }));

    // 開いた一覧などは、捕捉の段階で Esc の既定の動作を止めて自分を閉じる
    const usedByInnerWidget = (event: KeyboardEvent) => event.preventDefault();
    document.addEventListener("keydown", usedByInnerWidget, { capture: true });
    fireEvent.keyDown(dialog, { key: "Escape" });
    document.removeEventListener("keydown", usedByInnerWidget, { capture: true });
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    expect(fireEvent.keyDown(dialog, { key: "Escape", repeat: true })).toBe(false);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "適用" })).toHaveAttribute(
        "aria-busy",
        "true",
      ),
    );
    expect(fireEvent.keyDown(dialog, { key: "Escape" })).toBe(false);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });
});

describe("FormFindingLinks", () => {
  it("保存で拒まれた項目が残っている間だけ警告し、拒まれていない削除済みの項目では警告しない", async () => {
    const deletedItem = (id: number, endpointId: number) => ({
      ...linked(id, 5, endpointId),
      deleted: true,
    });
    const Harness = () => {
      const form = useForm<FindingFormInput>({
        defaultValues: {
          testItems: [deletedItem(1, 1), deletedItem(2, 2)],
          locations: [{ endpointId: "", roleId: "", parameter: "" }],
        },
      });
      return (
        <FormFindingLinks
          control={form.control}
          setValue={form.setValue}
          domainId={10}
          endpointOptions={[]}
          roleOptions={[]}
          rejectedTestItemIds={[2]}
        />
      );
    };
    renderWithProviders(<Harness />);
    expect(await screen.findByRole("alert")).toHaveTextContent("削除された診断項目");

    const dialog = await openDialog();
    const deleted = within(dialog).getByRole("group", { name: "削除された診断項目" });
    fireEvent.click(within(deleted).getByRole("checkbox", { name: /XSS GET \/e2/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("適用した紐づけをフォームの値に入れ、入力途中の行を残す", async () => {
    let form: ReturnType<typeof useForm<FindingFormInput>> | undefined;
    const Harness = () => {
      form = useForm<FindingFormInput>({
        resolver: zodResolver(findingFormSchema),
        defaultValues: {
          testItems: [],
          locations: [{ endpointId: "", roleId: "", parameter: "id" }],
        },
      });
      // isDirty は描画中に読んだときだけ更新される（フォームの画面は保存の状態の表示で読む）
      form.formState.isDirty;
      return (
        <FormFindingLinks
          control={form.control}
          setValue={form.setValue}
          domainId={10}
          endpointOptions={[]}
          roleOptions={[]}
          rejectedTestItemIds={[]}
        />
      );
    };
    renderWithProviders(<Harness />);
    const dialog = await openDialog();

    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "XSS GET /e2 を選択" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(findingApi.updateFindingApi).not.toHaveBeenCalled();
    expect(form?.getValues()).toMatchObject({
      testItems: [linked(2, 5, 2)],
      locations: [
        { endpointId: "2", roleId: "", parameter: "" },
        { endpointId: "", roleId: "", parameter: "id" },
      ],
    });
    expect(form?.formState.isDirty).toBe(true);
  });

  it("送信した後に行の順が変わると、入力の誤りを変わった後の行に示す", async () => {
    let form: ReturnType<typeof useForm<FindingFormInput>> | undefined;
    const Harness = () => {
      form = useForm<FindingFormInput>({
        resolver: zodResolver(findingFormSchema),
        defaultValues: {
          title: "XSS",
          testItems: [],
          locations: [{ endpointId: "", roleId: "", parameter: "id" }],
        },
      });
      form.formState.errors;
      return (
        <FormFindingLinks
          control={form.control}
          setValue={form.setValue}
          domainId={10}
          endpointOptions={[]}
          roleOptions={[]}
          rejectedTestItemIds={[]}
        />
      );
    };
    renderWithProviders(<Harness />);
    await act(() => form?.handleSubmit(() => {})());
    expect(form?.getFieldState("locations.0.endpointId").error).toBeDefined();

    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "XSS GET /e2 を選択" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "適用" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());

    // パラメータだけの行は2行目に移った
    expect(form?.getFieldState("locations.0.endpointId").error).toBeUndefined();
    expect(form?.getFieldState("locations.1.endpointId").error).toBeDefined();
  });
});
