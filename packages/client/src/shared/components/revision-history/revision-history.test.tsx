// @vitest-environment jsdom
import type { RevisionListResponse } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/test-utils";
import * as revisionApi from "./revision-api";
import type { RevisionField } from "./revision-fields";
import { RevisionHistory } from "./revision-history";

vi.mock("./revision-api", () => ({
  fetchRevisionListApi: vi.fn(),
  fetchRevisionApi: vi.fn(),
}));

interface Snapshot {
  title: string;
  status: string;
  tags: string[];
}

const FIELDS: RevisionField<Snapshot>[] = [
  { kind: "text", key: "title", label: "タイトル", text: (s) => s.title },
  { kind: "value", key: "status", label: "状態", value: (s) => s.status, render: (s) => s.status },
  {
    kind: "list",
    key: "tags",
    label: "タグ",
    items: (s) => s.tags.map((tag) => ({ key: tag, label: tag })),
  },
];

const SNAPSHOTS: Record<number, Snapshot> = {
  1: { title: "A", status: "s1", tags: ["x"] },
  2: { title: "A", status: "s1", tags: ["x", "y"] },
  3: { title: "B", status: "s1", tags: ["x", "y"] },
  4: { title: "B", status: "s2", tags: ["x", "y"] },
};

const LIST: RevisionListResponse = {
  currentVersion: 4,
  oldestVersion: 1,
  createdAt: "2026-11-01T00:00:00.000Z",
  items: [
    {
      version: 4,
      changedFields: ["status"],
      user: { id: 2, username: "bob" },
      createdAt: "2026-11-04T00:00:00.000Z",
    },
    {
      version: 3,
      changedFields: ["title"],
      user: { id: 1, username: "alice" },
      createdAt: "2026-11-03T00:00:00.000Z",
    },
    { version: 2, changedFields: ["tags"], user: null, createdAt: "2026-11-02T00:00:00.000Z" },
  ],
};

const renderHistory = (route = "/history") =>
  renderWithProviders(
    <RevisionHistory
      apiPath="/api/items/1"
      fields={FIELDS}
      workflowFields={["status"]}
      restoreActions={(version, laterChanges) => (
        <span>
          {[...laterChanges].some((key) => key !== "status")
            ? `v${version} で編集`
            : `v${version} は今のバージョン`}
        </span>
      )}
    />,
    { route },
  );

const sectionTitles = () =>
  screen.queryAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

describe("RevisionHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(revisionApi.fetchRevisionListApi).mockResolvedValue(LIST);
    vi.mocked(revisionApi.fetchRevisionApi).mockImplementation(async (_path, version) => ({
      version,
      snapshot: SNAPSHOTS[version],
    }));
  });

  it("最新のバージョンを直前のバージョンと比べ、変わった項目だけを出す", async () => {
    renderHistory();

    await waitFor(() => expect(sectionTitles()).toEqual(["状態"]));
    const versions = screen.getByRole("complementary", { name: "バージョンの一覧" });
    expect(within(versions).getByRole("link", { current: true })).toHaveTextContent("v4");
    expect(within(versions).getByRole("link", { name: /v2/ })).toHaveTextContent(
      "削除されたユーザー",
    );
    expect(within(versions).getByText("作成")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("3");
    // 最も古いバージョンは比べる相手が無いので、比較先には出さない
    const toOptions = within(screen.getByRole("combobox", { name: "比較先" })).getAllByRole(
      "option",
    );
    expect(toOptions.map((option) => option.textContent)).toEqual([
      "比較先 v4",
      "比較先 v3",
      "比較先 v2",
    ]);
    expect(screen.getByText("v4 は今のバージョン")).toBeInTheDocument();
    const status = screen.getByRole("heading", { name: "状態" }).closest("section");
    expect(within(status as HTMLElement).getByText("変更前:")).toBeInTheDocument();
    expect(within(status as HTMLElement).getByText("s2")).toBeInTheDocument();
  });

  it("内容の変更のみでは、進捗だけのバージョンを除き、表示している直前のバージョンと比べる", async () => {
    renderHistory("/history?view=content");

    await waitFor(() => expect(sectionTitles()).toEqual(["タイトル"]));
    const versions = screen.getByRole("complementary", { name: "バージョンの一覧" });
    expect(within(versions).queryByRole("link", { name: /v4/ })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("2");
    // 後の v4 は進捗だけの変更なので、v3 の内容は今の内容と同じ
    expect(screen.getByText("v3 は今のバージョン")).toBeInTheDocument();
  });

  it("一覧の項目は、追加した項目に記号を付ける", async () => {
    renderHistory();
    const versions = await screen.findByRole("complementary", { name: "バージョンの一覧" });

    fireEvent.click(within(versions).getByRole("link", { name: /v2/ }));

    await waitFor(() => expect(sectionTitles()).toEqual(["タグ"]));
    const tags = screen.getByRole("heading", { name: "タグ" }).closest("section") as HTMLElement;
    const after = within(tags).getByRole("list", { name: "変更後" });
    expect(within(after).getByText("追加:").closest("li")).toHaveTextContent("y");
    expect(within(tags).getByRole("list", { name: "変更前" })).toHaveTextContent("x");
    expect(within(tags).queryByText("削除:")).not.toBeInTheDocument();
  });

  it("内容の変更のみでは、飛ばしたバージョンの進捗の変更も比べない", async () => {
    vi.mocked(revisionApi.fetchRevisionListApi).mockResolvedValue({
      ...LIST,
      currentVersion: 3,
      items: LIST.items.slice(1).map((item, index) => ({
        ...item,
        changedFields: index === 0 ? ["title"] : ["status"],
      })),
    });
    const snapshots: Record<number, Snapshot> = {
      1: { title: "A", status: "s1", tags: [] },
      2: { title: "A", status: "s2", tags: [] },
      3: { title: "B", status: "s2", tags: [] },
    };
    vi.mocked(revisionApi.fetchRevisionApi).mockImplementation(async (_path, version) => ({
      version,
      snapshot: snapshots[version],
    }));
    renderHistory("/history?view=content");

    await waitFor(() => expect(sectionTitles()).toEqual(["タイトル"]));
    expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("1");
    fireEvent.click(screen.getByRole("switch", { name: "変更のない部分も表示" }));
    await waitFor(() => expect(sectionTitles()).toEqual(["タイトル", "タグ"]));
  });

  // v5 内容 / v4 進捗 / v3 内容 / v2 内容 / v1
  const mockFiveVersions = (v2Changes = ["tags"]) => {
    vi.mocked(revisionApi.fetchRevisionListApi).mockResolvedValue({
      ...LIST,
      currentVersion: 5,
      items: [
        {
          version: 5,
          changedFields: ["title"],
          user: { id: 1, username: "alice" },
          createdAt: "2026-11-05T00:00:00.000Z",
        },
        ...LIST.items.map((item) =>
          item.version === 2 ? { ...item, changedFields: v2Changes } : item,
        ),
      ],
    });
    vi.mocked(revisionApi.fetchRevisionApi).mockImplementation(async (_path, version) => ({
      version,
      snapshot: { ...SNAPSHOTS[4], ...SNAPSHOTS[version], ...(version === 5 && { title: "C" }) },
    }));
  };

  it("内容の変更のみの表示で比較先が隠れたら、それより前で最も近いバージョンを比較先にし、比較元は直前のバージョンに戻す", async () => {
    mockFiveVersions();
    renderHistory("/history?to=4&from=1");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("1"));

    fireEvent.click(screen.getByRole("radio", { name: "内容の変更のみ" }));

    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較先" })).toHaveValue("3"));
    expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("2");

    fireEvent.click(screen.getByRole("radio", { name: "すべて" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "すべて" })).toBeChecked());
    expect(screen.getByRole("combobox", { name: "比較先" })).toHaveValue("3");
  });

  it("隠れた比較先より前に表示するバージョンが無ければ、後で最も近いバージョンを比較先にする", async () => {
    mockFiveVersions(["status"]);
    renderHistory("/history?to=2&view=content");

    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較先" })).toHaveValue("3"));
  });

  it("隠れた比較先を選び直した後も、比較元を選べる", async () => {
    mockFiveVersions();
    renderHistory("/history?to=4&view=content");
    const fromSelect = await screen.findByRole("combobox", { name: "比較元" });
    await waitFor(() => expect(fromSelect).toHaveValue("2"));

    fireEvent.change(fromSelect, { target: { value: "1" } });

    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("1"));
    expect(screen.getByRole("combobox", { name: "比較先" })).toHaveValue("3");
  });

  it("内容の変更が無いときに、条件を解除すると、切り替えの「すべて」へフォーカスを移す", async () => {
    vi.mocked(revisionApi.fetchRevisionListApi).mockResolvedValue({
      ...LIST,
      items: LIST.items.map((item) => ({ ...item, changedFields: ["status"] })),
    });
    renderHistory("/history?view=content");

    fireEvent.click(await screen.findByRole("button", { name: "条件を解除" }));

    await waitFor(() => expect(sectionTitles()).toEqual(["状態"]));
    expect(screen.getByRole("radio", { name: "すべて" })).toHaveFocus();
  });

  it("比較元は比較先より前のバージョンだけを選べ、比較先を前に移すと直前のバージョンと比べる", async () => {
    renderHistory("/history");
    const fromSelect = await screen.findByRole("combobox", { name: "比較元" });
    expect(
      within(fromSelect)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["比較元 v3", "比較元 v2", "比較元 v1"]);

    fireEvent.change(fromSelect, { target: { value: "2" } });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("2"));

    fireEvent.change(screen.getByRole("combobox", { name: "比較先" }), { target: { value: "3" } });

    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("2"));
    await waitFor(() => expect(sectionTitles()).toEqual(["タイトル"]));
  });

  it("比較先を後に移しても、比較先より前の比較元はそのまま使う", async () => {
    renderHistory("/history?to=2");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("1"));

    fireEvent.change(screen.getByRole("combobox", { name: "比較先" }), { target: { value: "4" } });

    await waitFor(() => expect(screen.getByRole("combobox", { name: "比較先" })).toHaveValue("4"));
    expect(screen.getByRole("combobox", { name: "比較元" })).toHaveValue("1");
  });

  it("変更のない部分も表示すると、すべての項目を出す", async () => {
    renderHistory();
    await waitFor(() => expect(sectionTitles()).toEqual(["状態"]));

    fireEvent.click(screen.getByRole("switch", { name: "変更のない部分も表示" }));

    await waitFor(() => expect(sectionTitles()).toEqual(["タイトル", "状態", "タグ"]));
  });

  it("記録の無い対象は、まだ履歴が無いことを示す", async () => {
    vi.mocked(revisionApi.fetchRevisionListApi).mockResolvedValue({
      currentVersion: 1,
      oldestVersion: 1,
      createdAt: null,
      items: [],
    });
    renderHistory();

    expect(await screen.findByText("更新履歴はまだありません。")).toBeInTheDocument();
  });
});
