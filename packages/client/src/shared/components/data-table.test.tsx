import type { ListResponse } from "@riskarm/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { RowSelectionState } from "@tanstack/react-table";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Copy } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerConfirm, openMenu, renderWithProviders } from "../../test/test-utils";
import { type ListParams, useListParams } from "../hooks/use-list-params";
import {
  columnClassOf,
  createDataColumnHelper,
  type DataColumn,
  DataTable,
  rowActionsColumnMeta,
} from "./data-table";
import { RowActionsMenu } from "./row-actions-menu";
import { SidePanel, useReportUnsavedChanges } from "./side-panel";

interface Row {
  id: number;
  name: string;
}

const helper = createDataColumnHelper<Row>();
const columns = helper.columns([
  helper.accessor("name", { id: "name", header: "名前" }),
  helper.accessor("id", { id: "id", header: "ID", enableSorting: false }),
]);
const SORT_KEYS = ["name", "createdAt"] as const;
const FILTER_KEYS = ["name", "parity"] as const;

const fetchRows = vi.fn<(params: ListParams) => Promise<ListResponse<Row>>>();

const OWNER_FILTER_KEYS = ["owner", "ownerId"] as const;

/** 候補を出す検索欄。文字の確定は owner（部分一致）、候補の選択は ownerId（完全一致）で送る */
const ComboboxHarness: React.FC = () => {
  const list = useListParams(SORT_KEYS, { sort: "createdAt", order: "desc" }, OWNER_FILTER_KEYS);
  const query = useQuery({
    queryKey: ["rows", list.params],
    queryFn: () => fetchRows(list.params),
    placeholderData: keepPreviousData,
  });
  return (
    <DataTable
      label="行"
      columns={columns}
      query={query}
      list={list}
      getRowId={(row) => String(row.id)}
      emptyMessage="行がありません。"
      errorTitle="取得に失敗しました"
      columnFilters={{
        name: {
          kind: "combobox",
          label: "名前",
          options: [
            { value: "3", label: "alice" },
            { value: "4", label: "alicia" },
          ],
          missingLabel: "一覧に無い人",
          ...list.comboboxFilter("owner", "ownerId"),
        },
      }}
    />
  );
};

// 行の中のパネルのリンク。行のクリックで開いた後、このリンクへフォーカスを移す
const linkColumns = helper.columns([
  helper.accessor("name", {
    id: "name",
    header: "名前",
    cell: ({ getValue }) => (
      <a href="#open" data-panel-link>
        {getValue()}
      </a>
    ),
  }),
  helper.accessor("id", { id: "id", header: "ID", enableSorting: false }),
]);

const Harness: React.FC<{
  selectable?: boolean;
  currentRowId?: string | null;
  onRowActivate?: (row: Row) => void;
  columns?: DataColumn<Row>[];
}> = ({ selectable = false, currentRowId, onRowActivate, columns: columnsOverride }) => {
  const list = useListParams(SORT_KEYS, { sort: "createdAt", order: "desc" }, FILTER_KEYS);
  const query = useQuery({
    queryKey: ["rows", list.params],
    queryFn: () => fetchRows(list.params),
    placeholderData: keepPreviousData,
  });
  const [selection, setSelection] = useState<RowSelectionState>({});
  return (
    <>
      <output data-testid="selection">{Object.keys(selection).join(",")}</output>
      <DataTable
        label="行"
        columns={columnsOverride ?? (onRowActivate ? linkColumns : columns)}
        query={query}
        list={list}
        getRowId={(row) => String(row.id)}
        emptyMessage="行がありません。"
        errorTitle="取得に失敗しました"
        columnFilters={{
          name: { kind: "text", label: "名前", ...list.filter("name") },
          id: {
            kind: "select",
            label: "ID",
            options: [
              { value: "even", label: "偶数" },
              { value: "odd", label: "奇数" },
            ],
            ...list.filter("parity"),
          },
        }}
        rowSelection={selectable ? selection : undefined}
        onRowSelectionChange={setSelection}
        currentRowId={currentRowId}
        onRowActivate={onRowActivate}
      />
    </>
  );
};

const page = (items: Row[], total = items.length, pageNo = 1, pageSize = 50) => ({
  items,
  total,
  page: pageNo,
  pageSize,
});

describe("DataTable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("見出しのクリックで並べ替えを URL に反映し、1ページ目からサーバーに問い合わせる", async () => {
    fetchRows.mockResolvedValue(page([{ id: 1, name: "a" }], 120));
    renderWithProviders(<Harness />, { route: "/?page=2" });

    await screen.findByText("a");
    expect(fetchRows).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, pageSize: 50, sort: "createdAt", order: "desc" }),
    );
    const nameHeader = screen.getByRole("columnheader", { name: "名前" });
    expect(nameHeader).toHaveAttribute("aria-sort", "none");
    expect(screen.getByRole("columnheader", { name: "ID" })).not.toHaveAttribute("aria-sort");

    fireEvent.click(within(nameHeader).getByRole("button"));
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, sort: "name", order: "asc" }),
      ),
    );
    expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
    await waitFor(() => expect(window.location.search).toBe("?sort=name&order=asc"));

    fireEvent.click(within(nameHeader).getByRole("button"));
    await waitFor(() => expect(nameHeader).toHaveAttribute("aria-sort", "descending"));
  });

  it("ページ送りと件数の変更を URL に持ち、件数は次回のために保存する", async () => {
    fetchRows.mockImplementation(async (params) =>
      page([{ id: params.page, name: `p${params.page}` }], 120, params.page, params.pageSize),
    );
    renderWithProviders(<Harness />);

    await screen.findByText("p1");
    const summary = screen.getByRole("group", { name: "件数" });
    const paging = screen.getByRole("navigation", { name: "ページ送り" });
    expect(summary).toHaveTextContent("1–50件 / 120件");
    expect(paging).toHaveTextContent("1 / 3");
    fireEvent.click(within(paging).getByRole("button", { name: "次のページ" }));
    await screen.findByText("p2");
    await waitFor(() => expect(window.location.search).toBe("?page=2"));

    fireEvent.change(within(summary).getByRole("combobox", { name: "表示件数" }), {
      target: { value: "100" },
    });
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, pageSize: 100 }),
      ),
    );
    expect(localStorage.getItem("riskarm:pageSize")).toBe("100");
    await waitFor(() => expect(summary).toHaveTextContent("1–100件 / 120件"));
    expect(paging).toHaveTextContent("1 / 2");
  });

  it("URL に件数が無ければ保存した件数を使う", async () => {
    localStorage.setItem("riskarm:pageSize", "25");
    fetchRows.mockResolvedValue(page([]));
    renderWithProviders(<Harness />);
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(expect.objectContaining({ pageSize: 25 })),
    );
  });

  it("列の文字入力は入力が止まってから送り、選択式はすぐ送る。一致しなければまとめて解除できる", async () => {
    fetchRows.mockImplementation(async (params) =>
      params.filters?.name ? page([]) : page([{ id: 1, name: "a" }]),
    );
    renderWithProviders(<Harness />, { route: "/?page=2" });
    await screen.findByText("a");
    // 列見出しの数と名前は変えない
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["名前", "ID"]);

    fireEvent.change(screen.getByRole("combobox", { name: "IDで検索" }), {
      target: { value: "odd" },
    });
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, filters: { parity: "odd" } }),
      ),
    );

    fireEvent.change(screen.getByRole("searchbox", { name: "名前で検索" }), {
      target: { value: " zz " },
    });
    expect(await screen.findByText("条件に一致する項目はありません。")).toBeInTheDocument();
    expect(fetchRows).toHaveBeenLastCalledWith(
      expect.objectContaining({ filters: { name: "zz", parity: "odd" } }),
    );
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("name")).toBe("zz"));
    // 送った値が URL に戻っても、入力途中の空白は残す
    expect(screen.getByRole("searchbox", { name: "名前で検索" })).toHaveValue(" zz ");

    fireEvent.click(screen.getByRole("button", { name: "検索を解除" }));
    await screen.findByText("a");
    expect(screen.getByRole("searchbox", { name: "名前で検索" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "IDで検索" })).toHaveValue("");
  });

  it("候補を出す検索欄は、入力の確定を部分一致、候補の選択を id の完全一致で送り、選んだ候補の名前を示す", async () => {
    fetchRows.mockImplementation(async (params) =>
      params.filters?.owner || params.filters?.ownerId ? page([]) : page([{ id: 1, name: "a" }]),
    );
    renderWithProviders(<ComboboxHarness />, { route: "/?page=2" });
    await screen.findByText("a");
    const trigger = () => screen.getByRole("button", { name: /^名前で検索/ });

    // 入力して Enter で確定すると、候補が一致していても入力した文字で検索する
    fireEvent.click(trigger());
    const search = await screen.findByRole("combobox", { name: "検索" });
    fireEvent.change(search, { target: { value: "ali" } });
    expect(screen.getByRole("option", { name: "alicia" })).toBeInTheDocument();
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, filters: { owner: "ali" } }),
      ),
    );
    expect(trigger()).toHaveAccessibleName("名前で検索 ali");

    // 候補を選ぶと id で検索し、入力の条件は消す
    fireEvent.click(trigger());
    fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
      target: { value: "alici" },
    });
    fireEvent.click(screen.getByRole("option", { name: "alicia" }));
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ filters: { ownerId: "4" } }),
      ),
    );
    expect(trigger()).toHaveAccessibleName("名前で検索 alicia");

    // 入力したまま欄の外を押しても、入力した文字で検索する
    fireEvent.click(trigger());
    fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
      target: { value: "bob" },
    });
    // Radix は開いた後の次のタスクから欄の外の操作を待ち、押してから離した（click）ときに閉じる
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ filters: { owner: "bob" } }),
      ),
    );

    fireEvent.click(await screen.findByRole("button", { name: "検索を解除" }));
    await screen.findByText("a");
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("候補に無い id の URL では、id を見せずに候補に無いことを示す", async () => {
    fetchRows.mockResolvedValue(page([]));
    renderWithProviders(<ComboboxHarness />, { route: "/?ownerId=9" });
    expect(
      await screen.findByRole("button", { name: "名前で検索 一覧に無い人" }),
    ).toBeInTheDocument();
  });

  it("選択肢に無い値で検索した URL でも、選択欄にその値を示す", async () => {
    fetchRows.mockResolvedValue(page([]));
    renderWithProviders(<Harness />, { route: "/?parity=prime" });
    const select = await screen.findByRole("combobox", { name: "IDで検索" });
    expect(select).toHaveValue("prime");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["すべて", "prime", "偶数", "奇数"]);
  });

  it("古い URL に残った自由入力の検索語も、列の検索と同じく解除できる", async () => {
    fetchRows.mockImplementation(async (params) =>
      params.q ? page([]) : page([{ id: 1, name: "a" }]),
    );
    renderWithProviders(<Harness />, { route: "/?q=old" });
    fireEvent.click(await screen.findByRole("button", { name: "検索を解除" }));
    await screen.findByText("a");
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("domain 列に検索欄が無いと開発中にエラーを出す", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchRows.mockResolvedValue(page([{ id: 1, name: "a" }]));
    const domainColumns = helper.columns([
      helper.accessor("name", { id: "domain", header: "ドメイン" }),
    ]);
    renderWithProviders(<Harness columns={domainColumns} />);

    await screen.findByText("a");
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("columnFilters.domain"));
    consoleError.mockRestore();
  });

  it("範囲外のページを開いたら最後のページへ移る", async () => {
    fetchRows.mockImplementation(async (params) =>
      params.page > 3
        ? page([], 120, params.page)
        : page([{ id: 9, name: "last" }], 120, params.page),
    );
    renderWithProviders(<Harness />, { route: "/?page=9" });
    await screen.findByText("last");
    expect(fetchRows).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3 }));
  });

  it("0件のときに範囲外のページを開いたら1ページ目へ戻る", async () => {
    fetchRows.mockImplementation(async (params) => page([], 0, params.page));
    renderWithProviders(<Harness />, { route: "/?page=5" });
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(fetchRows).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
    expect(await screen.findByText("行がありません。")).toBeInTheDocument();
  });

  it("端のページのボタンはフォーカスを残したまま押せなくする", async () => {
    fetchRows.mockImplementation(async (params) =>
      page([{ id: params.page, name: `p${params.page}` }], 60, params.page),
    );
    renderWithProviders(<Harness />);
    await screen.findByText("p1");

    const next = screen.getByRole("button", { name: "次のページ" });
    next.focus();
    fireEvent.click(next);
    await screen.findByText("p2");
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).not.toBeDisabled();
    expect(next).toHaveFocus();

    fireEvent.click(next);
    expect(fetchRows).not.toHaveBeenCalledWith(expect.objectContaining({ page: 3 }));
  });

  it("IME の変換中は検索せず、確定してから検索する", async () => {
    fetchRows.mockResolvedValue(page([{ id: 1, name: "a" }]));
    renderWithProviders(<Harness />);
    await screen.findByText("a");

    const search = screen.getByRole("searchbox", { name: "名前で検索" });
    fireEvent.compositionStart(search);
    fireEvent.change(search, { target: { value: "けんさ" } });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(fetchRows).not.toHaveBeenCalledWith(
      expect.objectContaining({ filters: { name: "けんさ" } }),
    );

    fireEvent.change(search, { target: { value: "検索" } });
    fireEvent.compositionEnd(search);
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ filters: { name: "検索" } }),
      ),
    );
  });

  it("変換を確定しただけ（change なし）でも確定した値で検索する", async () => {
    fetchRows.mockResolvedValue(page([{ id: 1, name: "a" }]));
    renderWithProviders(<Harness />);
    await screen.findByText("a");

    const search = screen.getByRole("searchbox", { name: "名前で検索" }) as HTMLInputElement;
    fireEvent.compositionStart(search);
    search.value = "検索";
    fireEvent.compositionEnd(search);
    await waitFor(() =>
      expect(fetchRows).toHaveBeenLastCalledWith(
        expect.objectContaining({ filters: { name: "検索" } }),
      ),
    );
  });

  it("範囲外のページを補正している間は空の表示を出さない", async () => {
    fetchRows.mockImplementation(async (params) =>
      params.page > 1 ? page([], 0, params.page) : new Promise(() => {}),
    );
    renderWithProviders(<Harness />, { route: "/?page=5" });
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.queryByText("行がありません。")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
  });

  it("空とエラーを表示する", async () => {
    fetchRows.mockResolvedValueOnce(page([]));
    const { unmount } = renderWithProviders(<Harness />);
    expect(await screen.findByText("行がありません。")).toBeInTheDocument();
    unmount();

    // 検索の値が原因で失敗しても、検索欄は残して解除できるようにする
    fetchRows.mockRejectedValueOnce(new Error("接続できません"));
    renderWithProviders(<Harness />, { route: "/?name=bad" });
    expect(await screen.findByRole("alert")).toHaveTextContent("取得に失敗しました");
    expect(screen.getByRole("searchbox", { name: "名前で検索" })).toHaveValue("bad");
    fetchRows.mockResolvedValueOnce(page([{ id: 1, name: "a" }]));
    fireEvent.click(screen.getByRole("button", { name: "検索を解除" }));
    expect(await screen.findByText("a")).toBeInTheDocument();
  });

  it("選択列で行を選べる", async () => {
    fetchRows.mockResolvedValue(
      page([
        { id: 1, name: "a" },
        { id: 2, name: "b" },
      ]),
    );
    renderWithProviders(<Harness selectable />);
    await screen.findByText("a");

    fireEvent.click(screen.getAllByRole("checkbox", { name: "行を選択" })[1]);
    expect(screen.getByTestId("selection")).toHaveTextContent("2");
    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    expect(screen.getByTestId("selection")).toHaveTextContent("1,2");
  });

  it("選択欄のセルは余白まで選択欄のラベルで覆い、押すと行を開かずに選択を切り替える", async () => {
    fetchRows.mockResolvedValue(page([{ id: 1, name: "a" }]));
    const onRowActivate = vi.fn();
    renderWithProviders(<Harness selectable onRowActivate={onRowActivate} />);
    const checkbox = await screen.findByRole("checkbox", { name: "行を選択" });
    const label = checkbox.closest("label");
    if (!label) throw new Error("選択欄のラベルがありません");
    // ラベルはセルの余白に広げた疑似要素で押せるので、セルの余白の押下はラベルの押下になる
    expect(label.closest("td")).toBe(checkbox.closest("td"));

    fireEvent.click(label);
    expect(screen.getByTestId("selection")).toHaveTextContent("1");
    expect(onRowActivate).not.toHaveBeenCalled();
  });

  it("パネルで開いている行だけに aria-current を付ける", async () => {
    fetchRows.mockResolvedValue(
      page([
        { id: 1, name: "a" },
        { id: 2, name: "b" },
      ]),
    );
    renderWithProviders(<Harness currentRowId="2" />);
    const opened = (await screen.findByText("b")).closest("tr");
    expect(opened).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("a").closest("tr")).not.toHaveAttribute("aria-current");
  });

  it("保存していない入力があるときは、行のクリックで確かめてから開き、その行のリンクへフォーカスを移す。開いている行では確かめない", async () => {
    fetchRows.mockResolvedValue(
      page([
        { id: 1, name: "a" },
        { id: 2, name: "b" },
      ]),
    );
    const DirtyForm = () => {
      useReportUnsavedChanges(true);
      return null;
    };
    const onRowActivate = vi.fn();
    renderWithProviders(
      <>
        <Harness currentRowId="1" onRowActivate={onRowActivate} />
        <SidePanel title="項目" onClose={vi.fn()}>
          <DirtyForm />
        </SidePanel>
      </>,
    );
    const idCell = async (name: string) =>
      within((await screen.findByRole("link", { name })).closest("tr") as HTMLElement).getAllByRole(
        "cell",
      )[1];

    fireEvent.click(await idCell("a"));
    expect(onRowActivate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(await idCell("b"));
    await answerConfirm(/保存していない入力/, "cancel");
    expect(onRowActivate).toHaveBeenCalledTimes(1);

    fireEvent.click(await idCell("b"));
    await answerConfirm(/保存していない入力/, "confirm");
    await waitFor(() => expect(onRowActivate).toHaveBeenLastCalledWith({ id: 2, name: "b" }));
    expect(screen.getByRole("link", { name: "b" })).toHaveFocus();
  });

  it("行の中のメニューの項目を押しても行を開かない", async () => {
    fetchRows.mockResolvedValue(page([{ id: 1, name: "a" }]));
    const onCopy = vi.fn();
    const onRowActivate = vi.fn();
    const menuColumns = helper.columns([
      ...linkColumns,
      helper.display({
        id: "actions",
        header: "操作",
        meta: rowActionsColumnMeta,
        cell: () => <RowActionsMenu items={[{ label: "複製", icon: Copy, onSelect: onCopy }]} />,
      }),
    ]);
    renderWithProviders(<Harness onRowActivate={onRowActivate} columns={menuColumns} />);

    await openMenu("その他の操作");
    // メニューは Portal で行の外に描かれるが、React のクリックは行の onClick にも届く
    fireEvent.click(await screen.findByRole("menuitem", { name: "複製" }));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onRowActivate).not.toHaveBeenCalled();
  });
});

describe("columnClassOf", () => {
  const column = (id: string) => ({ id, columnDef: { meta: { hideWithPanel: true } } });
  const hiddenWithPanel = (id: string, filtered: string[], sortId: string) =>
    columnClassOf(column(id), { filteredIds: new Set(filtered), sortId }).includes(
      "with-side-panel:hidden",
    );

  it("パネルを開いている間に隠す列でも、条件を指定した列と並べ替えに使っている列は隠さない", () => {
    expect(hiddenWithPanel("updatedAt", [], "title")).toBe(true);
    expect(hiddenWithPanel("updatedAt", ["updatedAt"], "title")).toBe(false);
    expect(hiddenWithPanel("updatedAt", [], "updatedAt")).toBe(false);
  });
});
