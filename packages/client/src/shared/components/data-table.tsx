import type { ListResponse } from "@riskarm/shared";
import {
  type CellData,
  type ColumnDef,
  createColumnHelper,
  type RowData,
  type RowSelectionState,
  rowSelectionFeature,
  rowSortingFeature,
  type SortingState,
  type TableFeatures,
  tableFeatures,
  type Updater,
  useTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, Filter } from "lucide-react";
import type React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  ListComboboxFilterBinding,
  ListFilterBinding,
  ListState,
} from "../hooks/use-list-params";
import { ActionIcons } from "./action-icons";
import { Button } from "./button";
import { ComboboxField } from "./combobox-field";
import { ErrorState } from "./error-state";
import { CompactSelect } from "./field";
import { ListActionBar } from "./list-action-bar";
import { PageNav, PageSummary } from "./pagination";
import { leavePanel } from "./side-panel";
import { SkeletonRows } from "./skeleton";
import {
  checkboxClass,
  fillColumnClass,
  filterFieldBaseClass,
  focusRingClass,
  insetFocusRingClass,
} from "./styles";
import {
  Table,
  TableBody,
  TableCell,
  TableEmptyRow,
  TableHeader,
  TableHeaderCell,
  TableRow,
  TableToolbar,
} from "./table";
import { Tooltip } from "./tooltip";

declare module "@tanstack/react-table" {
  interface ColumnMeta<
    in out TFeatures extends TableFeatures,
    in out TData extends RowData,
    TValue extends CellData = CellData,
  > {
    /** 見出しとセルの両方に付ける class（text-center など） */
    className?: string;
    /**
     * 列の幅を className の幅（w-56 など）で固定し、中身を 1 行で省略する。中身を列の幅の計算に含めないので、
     * 行のデータや検索の結果で列の幅が変わらない。値が文字列なら全文を title で示す
     */
    truncate?: boolean;
    /** 横のパネルを開いている間は隠す、優先度の低い列。残す列が狭い表の幅に収まるようにする */
    hideWithPanel?: boolean;
  }
}

/** 並べ替えとページ分割はサーバーが行い、表は受け取った順に並べる */
export const dataTableFeatures = tableFeatures({ rowSortingFeature, rowSelectionFeature });
export type DataTableFeatures = typeof dataTableFeatures;

// biome-ignore lint/suspicious/noExplicitAny: 列ごとに値の型が違う列定義を1つの配列に並べるため
export type DataColumn<TData extends RowData> = ColumnDef<DataTableFeatures, TData, any>;

/** 行末の「…」メニューの列。どの表でも同じ幅にして中央に置き、横にスクロールしても右端に残す */
export const rowActionsColumnMeta = {
  className: "text-center whitespace-nowrap sticky-end-cell",
};

/**
 * タイトルや説明など、文章を折り返して見せる列。ほかの列の残りの幅をすべて受ける（表に 1 つだけ置く）。
 * パネルの横の狭い表でも、列の幅を min-w-48 より狭くしない
 */
export const wideTextColumnMeta = { className: "min-w-48" };

/**
 * 状態・危険度・人の名前・日時・件数など、値の短い列。中身の幅（下限は検索欄の幅）に縮めて折り返さず、
 * 残りの幅を wideTextColumnMeta の列に渡す。値の長さに上限があるので、行のデータで列の幅がほぼ変わらない
 */
export const shortColumnClass = "w-px whitespace-nowrap";

/** 状態・危険度のように、決まった短い値の列。値を中央にそろえる。人の名前の列は左にそろえる（shortColumnClass） */
export const centerColumnMeta = { className: `${shortColumnClass} text-center` };

/** 属性のバッジを並べる列。幅を固定してバッジは列の中で折り返し、文章の列に残りの幅を渡す */
export const attributesColumnMeta = { className: "w-56" };

/** パスや URL のように途中で折り返すと読みにくい値の、残りの幅を受ける列。1 行で省略し、全文は title で示す */
export const wideTruncatedColumnMeta = { ...wideTextColumnMeta, truncate: true };

type ClassColumn = {
  id: string;
  columnDef: { meta?: { className?: string; hideWithPanel?: boolean } };
};

/**
 * 列の meta から、見出し・検索欄・セルに付ける class を作る。
 * 条件を指定した列と並べ替えに使っている列は、見えない条件や並びの元が残らないよう、パネルを開いている間も隠さない
 */
export const columnClassOf = (
  { id, columnDef: { meta } }: ClassColumn,
  { filteredIds, sortId }: { filteredIds: ReadonlySet<string>; sortId: string },
) =>
  `${meta?.className ?? ""} ${meta?.hideWithPanel && !filteredIds.has(id) && id !== sortId ? "with-side-panel:hidden" : ""}`;

export const createDataColumnHelper = <TData extends RowData>() =>
  createColumnHelper<DataTableFeatures, TData>();

const FILTER_DEBOUNCE_MS = 300;

export interface FilterOption {
  value: string;
  label: string;
}

interface FilterLabel {
  /** 読み上げ用の欄の名前（「タイトル」なら「タイトルで検索」） */
  label: string;
}

/**
 * 列の見出しの下に置く検索欄。文章は文字入力、決まった値は選択式にする。
 * 人やドメインのように候補を出せる名前は combobox にし、候補を選ぶと id、文字を入れると名前の部分一致で検索する
 */
export type ColumnFilter =
  | (ListFilterBinding & FilterLabel & { kind: "text" })
  | (ListFilterBinding &
      FilterLabel & {
        kind: "select";
        options: readonly FilterOption[];
        /** 選択肢に無い値の表示。省略すると値をそのまま出す（値と表示が同じ選択肢向け） */
        missingLabel?: string;
      })
  | (ListComboboxFilterBinding &
      FilterLabel & {
        kind: "combobox";
        /** value は id */
        options: readonly FilterOption[];
        /** 候補に無い id の表示（missingOptionLabel） */
        missingLabel: string;
      });

/**
 * 選択肢を取得して作る検索欄で、選択肢に無い値（読み込み中、取得失敗、削除済みなど）の表示。
 * id を値にする選択肢で、URL の id をそのまま見せないために使う
 */
export const missingOptionLabel = (
  noun: string,
  query: { data: unknown; isError: boolean },
): string =>
  query.data ? `一覧に無い${noun}` : query.isError ? `${noun}を取得できません` : "読み込み中";

/**
 * 選択肢の API（id と表示名）の取得結果を、候補を出す検索欄（kind: "combobox"）の候補と、候補に無い id の表示にする
 *
 * @example
 * { kind: "combobox", label: "担当者", ...idCandidates("ユーザー", useUserOptionsQuery()), ...list.comboboxFilter("assignee", "assigneeId") }
 */
export const idCandidates = (
  noun: string,
  query: { data: readonly { id: number; label: string }[] | undefined; isError: boolean },
): { options: FilterOption[]; missingLabel: string } => ({
  options: (query.data ?? []).map((option) => ({ value: String(option.id), label: option.label })),
  missingLabel: missingOptionLabel(noun, query),
});

/** 値と表示が同じ選択肢（被害度など） */
export const toFilterOptions = (values: readonly string[]): FilterOption[] =>
  values.map((value) => ({ value, label: value }));

/** 一覧 API のクエリ結果のうち表が使う部分（useQuery の戻り値をそのまま渡せる） */
export interface ListQueryResult<TData> {
  data: ListResponse<TData> | undefined;
  error: unknown;
  isPending: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}

interface DataTableProps<TData extends RowData, K extends string> {
  /** 表のアクセシブルネーム */
  label: string;
  columns: DataColumn<TData>[];
  query: ListQueryResult<TData>;
  /** 検索の値は columnFilters で受け取るので、ここでは使わない */
  list: Omit<ListState<K>, "filter" | "comboboxFilter">;
  getRowId: (row: TData) => string;
  emptyMessage: string;
  errorTitle: string;
  /** ツールバーの左に置く部品（表示の切替・選択数・一括操作） */
  toolbarStart?: React.ReactNode;
  /** ツールバーの右に置く部品（削除済みも表示の Switch） */
  toolbarEnd?: React.ReactNode;
  /** 表の下の行（ListActionBar）の右に置く作成・追加・インポートのボタン。主ボタンを最後に渡す */
  actions?: React.ReactNode;
  /**
   * パネルで開いている行の id（getRowId の値か、それを文字列にする前の数値）。渡すと行に左端の帯を付け、
   * 一致する行を aria-current="true" で示す。パネルを開く表では、開いていないときも null を渡す
   */
  currentRowId?: string | number | null;
  /** 列 id ごとの検索欄。指定中に0件なら、まとめて解除する操作を出す */
  columnFilters?: Partial<Record<string, ColumnFilter>>;
  /**
   * 行の余白のクリックで呼ぶ（パネルを開く）。行の中のリンクやボタン、選択欄のクリックと文字の選択では呼ばない。
   * 行の中のリンクのうち data-panel-link を持つもの（PanelLink、詳細ページがある一覧は DetailTitleLink のタイトル）に
   * フォーカスを移してから呼ぶので、パネルを閉じたときはそのリンクへ戻る。
   * キーボードでは PanelLink でパネルを、DetailTitleLink で詳細ページを開く
   */
  onRowActivate?: (row: TData) => void;
  /**
   * onRowActivate で開けない行（削除済みなど）は false を返す。省略するとすべての行を開ける。
   * 開けない行は文字色を変え、ホバーの背景を付けない
   */
  isRowActivatable?: (row: TData) => boolean;
  /** 少しの間だけ強調の背景にする行の id（復元した行など）。currentRowId と同じく数値も受け取る */
  highlightedRowId?: string | number | null;
  /** 渡すと先頭に選択列を出す（一括操作用） */
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (selection: RowSelectionState) => void;
  /** 選択できない行（エラーの行など）はその理由を返す。チェックボックスのツールチップに出す */
  getRowSelectBlockedReason?: (row: TData) => string | undefined;
  /** 選択のチェックボックスの名前に使う行の要約。省略すると「行を選択」 */
  getRowLabel?: (row: TData) => string;
  /**
   * 画面に収める一覧にする（既定）。ページ全体をスクロールさせず、見出しなどの下の残りの高さで表の中をスクロールさせる。
   * main から表までの要素には fillColumnClass を付ける。インポートのプレビューのように表の下に続きがある画面では false にする
   */
  fillScreen?: boolean;
}

const resolve = <T,>(updater: Updater<T>, current: T): T =>
  typeof updater === "function" ? (updater as (old: T) => T)(current) : updater;

const ARIA_SORT = { asc: "ascending", desc: "descending" } as const;

/**
 * サーバーでページ分割・並べ替えする一覧の表。状態（ページ・件数・ソート・検索語）は
 * `useListParams` で URL に持ち、取得は呼び出し側の useQuery（keepPreviousData）が行う。
 * 列の id はサーバーのソートキーと同じにする。
 */
export function DataTable<TData extends RowData, K extends string>({
  label,
  columns,
  query,
  list,
  getRowId,
  emptyMessage,
  errorTitle,
  toolbarStart,
  toolbarEnd,
  actions,
  currentRowId,
  columnFilters,
  onRowActivate,
  isRowActivatable,
  highlightedRowId,
  rowSelection,
  onRowSelectionChange,
  getRowSelectBlockedReason,
  getRowLabel,
  fillScreen = true,
}: DataTableProps<TData, K>): React.ReactElement {
  const { params } = list;
  const sorting: SortingState = useMemo(
    () => [{ id: params.sort, desc: params.order === "desc" }],
    [params.sort, params.order],
  );
  const selectable = rowSelection !== undefined;
  const allColumns = useMemo(
    () =>
      selectable
        ? [
            selectionColumn(
              getRowSelectBlockedReason as ((row: RowData) => string | undefined) | undefined,
              getRowLabel as ((row: RowData) => string) | undefined,
            ) as DataColumn<TData>,
            ...columns,
          ]
        : columns,
    [selectable, columns, getRowSelectBlockedReason, getRowLabel],
  );

  const table = useTable({
    features: dataTableFeatures,
    columns: allColumns,
    data: query.data?.items ?? EMPTY_ROWS,
    getRowId: (row) => getRowId(row as TData),
    manualSorting: true,
    enableMultiSort: false,
    enableSortingRemoval: false,
    sortDescFirst: false,
    enableRowSelection:
      selectable && getRowSelectBlockedReason
        ? (row) => getRowSelectBlockedReason(row.original as TData) === undefined
        : selectable,
    state: { sorting, rowSelection: rowSelection ?? {} },
    onSortingChange: (updater) => {
      const [next] = resolve(updater, sorting);
      if (next) list.setSort(next.id as K, next.desc ? "desc" : "asc");
    },
    onRowSelectionChange: (updater) => onRowSelectionChange?.(resolve(updater, rowSelection ?? {})),
  });

  // 今のページが範囲外なら（削除の後や古い URL など）最後のページへ移る。
  // 移動先は今より前のページか1ページ目なので、移った先で再び補正されることはない
  const { data } = query;
  useEffect(() => {
    if (isOutOfRangePage(data) && data.page === params.page) {
      list.setPage(Math.max(1, Math.ceil(data.total / data.pageSize)));
    }
  }, [data, params.page, list.setPage]);

  // ドメイン列の検索欄の付け忘れを、表を描くテストのログで見つける
  const missesDomainFilter =
    import.meta.env.DEV &&
    columnFilters?.domain === undefined &&
    table.getAllLeafColumns().some((column) => column.id === "domain");
  useEffect(() => {
    if (missesDomainFilter) {
      console.error(
        `DataTable「${label}」: domain 列があるのに columnFilters.domain がありません。ドメインの候補の検索欄を付けてください`,
      );
    }
  }, [missesDomainFilter, label]);

  // 範囲外のページの応答（補正前、または補正後の取得中に残る前の応答）は読み込み中として見せる（空状態にしない）
  const isCorrectingPage = isOutOfRangePage(data);
  const columnCount = allColumns.length;
  const isRefetching = query.isFetching && !query.isPending;
  const activeFilters = Object.values(columnFilters ?? {}).filter(isFilterActive);
  // 古い URL に残った自由入力の検索語も、画面から解除できるよう列の検索と同じく扱う
  const isFiltered = activeFilters.length > 0 || Boolean(params.q);
  const clearConditions = () => {
    if (params.q) list.setQuery("");
    for (const f of activeFilters) f?.onChange("");
  };
  const keptColumns = {
    filteredIds: new Set(
      Object.entries(columnFilters ?? {})
        .filter(([, filter]) => isFilterActive(filter))
        .map(([id]) => id),
    ),
    sortId: params.sort,
  };
  const hasPagination = data !== undefined && !query.error;
  const hasFilterRow = columnFilters !== undefined && Object.keys(columnFilters).length > 0;

  // @container は、ツールバーに置く部品が表の幅に合わせて文字を省くため
  return (
    <div
      data-fill-screen={fillScreen || undefined}
      className={`@container gap-3 ${fillColumnClass}`}
    >
      {(toolbarStart || toolbarEnd) && <TableToolbar start={toolbarStart} end={toolbarEnd} />}

      <div className={`gap-2 ${fillColumnClass}`}>
        {/* 取得に失敗しても見出しと検索欄は残し、条件を直せるようにする */}
        <div className={`relative ${fillColumnClass}`}>
          {isRefetching && (
            <div className="absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden" aria-hidden="true">
              <div className="h-full progress-indeterminate" />
            </div>
          )}
          <Table
            aria-label={label}
            aria-busy={query.isFetching || undefined}
            // 固定した見出しの下にフォーカスした行が隠れないよう、見出しの高さ分だけ余白を取る
            // 検索欄の行があるときは、その高さも含める
            scrollClassName={`min-h-0 overflow-auto max-h-table scroll-pb-2 ${hasFilterRow ? "scroll-pt-19" : "scroll-pt-10"}`}
          >
            <TableHeader className="sticky top-0 z-10">
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => {
                    const { column } = header;
                    const sorted = column.getIsSorted();
                    const className = columnClassOf(column, keptColumns);
                    // 欄は見出しの下にあるが、スクロールで見出しだけが見えるときも条件の有無を示す
                    const filterIcon = isFilterActive(columnFilters?.[column.id]) ? (
                      <Filter className="size-3.5 shrink-0 text-text-primary" aria-hidden="true" />
                    ) : null;
                    if (!column.getCanSort()) {
                      return (
                        <TableHeaderCell key={header.id} className={className}>
                          <span className="inline-flex items-center gap-1">
                            <table.FlexRender header={header} />
                            {filterIcon}
                          </span>
                        </TableHeaderCell>
                      );
                    }
                    const SortIcon =
                      sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ChevronsUpDown;
                    return (
                      <TableHeaderCell
                        key={header.id}
                        className={className}
                        aria-sort={sorted ? ARIA_SORT[sorted] : "none"}
                      >
                        {/*
                          見出しのセル（TableHeaderCell の px-3 py-2）の余白をボタンで覆い、押せる範囲をセルの高さいっぱいにする。
                          余白は負のマージンで打ち消すので文字の位置は変わらない。枠はセルの端に重なるので内側に描く
                        */}
                        <button
                          type="button"
                          onClick={column.getToggleSortingHandler()}
                          className={`group -mx-3 -my-2 inline-flex items-center gap-1 px-3 py-2 cursor-pointer hover:text-text-primary ${insetFocusRingClass}`}
                        >
                          <table.FlexRender header={header} />
                          {filterIcon}
                          {/* 並べ替えていない列のアイコンは、押せることを示すホバーとフォーカスのときだけ出す */}
                          <SortIcon
                            className={`size-3.5 shrink-0 ${sorted ? "text-text-primary" : "text-text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}
                            aria-hidden="true"
                          />
                        </button>
                      </TableHeaderCell>
                    );
                  })}
                </tr>
              ))}
              {hasFilterRow && (
                // 表の行・セルとしては数えない（列見出しの数と名前を変えない）。
                // 中の欄はそれぞれ「〇〇で検索」の名前を持つ
                // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: tr にはどのロールも付けられる（ARIA in HTML）。行として数えないために none にする
                <tr role="none">
                  {table.getAllLeafColumns().map((column) => {
                    const columnFilter = columnFilters?.[column.id];
                    return (
                      <td
                        key={column.id}
                        role="none"
                        className={`border-b border-border px-3 py-1 align-top ${columnClassOf(column, keptColumns)}`}
                      >
                        {columnFilter && <ColumnFilterField filter={columnFilter} />}
                      </td>
                    );
                  })}
                </tr>
              )}
            </TableHeader>
            <TableBody>
              {query.error ? (
                <tr>
                  <td colSpan={columnCount} className="px-4 py-6">
                    <ErrorState
                      title={errorTitle}
                      error={query.error}
                      onRetry={() => query.refetch()}
                    />
                    {isFiltered && (
                      <Button
                        className="mt-3"
                        variant="secondary"
                        size="sm"
                        outline
                        icon={ActionIcons.close}
                        onClick={clearConditions}
                      >
                        検索を解除
                      </Button>
                    )}
                  </td>
                </tr>
              ) : query.isPending || isCorrectingPage ? (
                <SkeletonRows
                  columns={table
                    .getAllLeafColumns()
                    .map((column) => columnClassOf(column, keptColumns))}
                />
              ) : table.getRowModel().rows.length === 0 ? (
                <TableEmptyRow
                  colSpan={columnCount}
                  action={
                    isFiltered && (
                      <Button
                        variant="secondary"
                        size="sm"
                        outline
                        icon={ActionIcons.close}
                        onClick={clearConditions}
                      >
                        検索を解除
                      </Button>
                    )
                  }
                >
                  {isFiltered ? "条件に一致する項目はありません。" : emptyMessage}
                </TableEmptyRow>
              ) : (
                table.getRowModel().rows.map((row) => {
                  const isCurrent = currentRowId != null && row.id === String(currentRowId);
                  const opensOnClick = onRowActivate !== undefined;
                  const activatable = opensOnClick && (isRowActivatable?.(row.original) ?? true);
                  // 帯を tr の ::before に描くと Chrome が匿名のセルを作って列がずれるので、先頭のセルに描く
                  const barClass =
                    currentRowId === undefined
                      ? ""
                      : `selection-bar-start ${isCurrent ? "selection-bar-on" : ""}`;
                  return (
                    <TableRow
                      key={row.id}
                      aria-selected={selectable ? row.getIsSelected() : undefined}
                      aria-current={isCurrent || undefined}
                      inactive={opensOnClick && !activatable}
                      highlighted={highlightedRowId != null && row.id === String(highlightedRowId)}
                      onClick={
                        activatable
                          ? (event) => {
                              const target = event.target as HTMLElement;
                              // 行のメニューは Portal で行の外に描かれるが、React のクリックは React のツリーを伝わってここに届く
                              if (!event.currentTarget.contains(target)) return;
                              if (target.closest(INTERACTIVE_SELECTOR)) return;
                              if (window.getSelection()?.toString()) return;
                              const link =
                                event.currentTarget.querySelector<HTMLElement>("[data-panel-link]");
                              const activate = () => {
                                // パネルを閉じたときにこの行へ戻れるよう、行の中のパネルのリンクにフォーカスを置く
                                link?.focus({ preventScroll: true });
                                onRowActivate?.(row.original);
                              };
                              // 開いている行では開き替えないので、保存していない入力を確かめない
                              if (isCurrent) activate();
                              // 確定した後は、確認のダイアログが閉じたときにもこの行のリンクへ戻す
                              else void leavePanel(activate, { focusAfterDiscard: () => link });
                            }
                          : undefined
                      }
                      className={activatable ? "cursor-pointer" : undefined}
                    >
                      {row.getAllCells().map((cell, cellIndex) => {
                        const { meta } = cell.column.columnDef;
                        const value = cell.getValue();
                        return (
                          <TableCell
                            key={cell.id}
                            className={`${columnClassOf(cell.column, keptColumns)} ${cellIndex === 0 ? barClass : ""}`}
                          >
                            {meta?.truncate ? (
                              // w-0 min-w-full で中身を列の幅の計算に含めず、列の幅（meta.className）に収める。
                              // 中のリンクのフォーカスの枠（outline-offset-2）を切らないよう、clip の外に 4px 描かせる。
                              // 直下のリンクはセルの幅に収めて 1 行で省略し、枠の右辺が clip の外に出ないようにする
                              <div
                                className="w-0 min-w-full overflow-clip [overflow-clip-margin:0.25rem] text-ellipsis whitespace-nowrap [&>a]:inline-block [&>a]:max-w-full [&>a]:truncate [&>a]:align-top"
                                title={typeof value === "string" && value ? value : undefined}
                              >
                                <table.FlexRender cell={cell} />
                              </div>
                            ) : (
                              <table.FlexRender cell={cell} />
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        {(actions || !query.error) && (
          <ListActionBar
            summary={
              !query.error && (
                <PageSummary
                  page={params.page}
                  pageSize={params.pageSize}
                  total={data?.total}
                  onPageSizeChange={list.setPageSize}
                />
              )
            }
            pagination={
              hasPagination && (
                <PageNav
                  page={params.page}
                  pageSize={params.pageSize}
                  total={data.total}
                  onPageChange={list.setPage}
                />
              )
            }
          >
            {actions}
          </ListActionBar>
        )}
      </div>
    </div>
  );
}

const EMPTY_ROWS: never[] = [];

/**
 * 範囲外のページの応答か。DataTable は最後のページへ移し、移った先の応答が届くまで読み込み中として見せる。
 * 一覧が空になったとはみなさない
 */
export function isOutOfRangePage<T extends { page: number; items: readonly unknown[] }>(
  data: T | undefined,
): data is T {
  return data !== undefined && data.page > 1 && data.items.length === 0;
}

/** 行のクリックとして扱わない、行の中の操作部品 */
const INTERACTIVE_SELECTOR = "a, button, input, select, textarea, label, [role='button']";

const selectionColumn = (
  getBlockedReason: ((row: RowData) => string | undefined) | undefined,
  getRowLabel: ((row: RowData) => string) | undefined,
): DataColumn<RowData> => ({
  id: "select",
  enableSorting: false,
  // relative は、選択欄のラベルをセルの余白まで広げるため
  meta: { className: "relative w-px" },
  header: ({ table }) => (
    <input
      type="checkbox"
      className={checkboxClass}
      aria-label="このページをすべて選択"
      checked={table.getIsAllPageRowsSelected()}
      ref={(input) => {
        if (input) {
          input.indeterminate =
            table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected();
        }
      }}
      onChange={table.getToggleAllPageRowsSelectedHandler()}
    />
  ),
  cell: ({ row }) => (
    <RowSelectCheckbox
      label={getRowLabel ? `${getRowLabel(row.original)} を選択` : "行を選択"}
      checked={row.getIsSelected()}
      blockedReason={getBlockedReason?.(row.original)}
      onToggle={row.getToggleSelectedHandler()}
    />
  ),
});

/**
 * 行の選択のチェックボックス。選べない行は理由をツールチップと説明で示し、選択の状態は変えずに見せる。
 * 選べる・選べないが切り替わってもフォーカスが外れないよう、同じ要素のままにする
 */
const RowSelectCheckbox: React.FC<{
  label: string;
  checked: boolean;
  blockedReason: string | undefined;
  onToggle: (event: unknown) => void;
}> = ({ label, checked, blockedReason, onToggle }) => {
  const reasonId = useId();
  const blocked = blockedReason !== undefined;
  return (
    // セルの余白を押しても行を開かず選択を切り替えるよう、ラベルの ::before をセル全体に広げる。
    // チェックボックスは relative で ::before より上に置き、選べない理由のツールチップをホバーで出す
    <label
      className={`before:absolute before:inset-0 ${blocked ? "cursor-not-allowed" : "cursor-pointer"}`}
    >
      {/* 選べない理由をツールチップで示すため、disabled にせずフォーカスを残す */}
      <Tooltip content={blockedReason}>
        <input
          type="checkbox"
          className={`relative ${checkboxClass} ${blocked ? "cursor-not-allowed opacity-50" : ""}`}
          aria-label={label}
          aria-disabled={blocked || undefined}
          {...(blocked && { "aria-describedby": reasonId })}
          checked={checked}
          // 選べない間は変更を受け取らず、表示を checked に戻す（click の既定の動きを止めると表示が checked と食い違う）
          onChange={(event) => {
            if (!blocked) onToggle(event);
          }}
        />
      </Tooltip>
      {blocked && (
        <span id={reasonId} hidden>
          {blockedReason}
        </span>
      )}
    </label>
  );
};

/** 検索欄に条件が入っているか。空の値は「すべて」を表す */
const isFilterActive = (filter: ColumnFilter | undefined) =>
  Boolean(filter?.value || (filter?.kind === "combobox" && filter.selectedId));

// 条件が入った欄は枠の色と選択中の背景で示す（data-active）。ライトでは枠の色だけでは通常の枠と見分けにくい
const filterActiveClass = "data-active:border-accent-strong data-active:bg-selected";
// 狭い列でも「すべて」や入力した文字が読める幅を保つ
const filterWidthClass = "w-full min-w-24";

/** 列の検索欄。文字入力は入力が止まってから反映し、変換中の未確定の文字では検索しない */
const ColumnFilterField: React.FC<{ filter: ColumnFilter }> = ({ filter }) => {
  const ariaLabel = `${filter.label}で検索`;
  if (filter.kind === "select") {
    // URL の値が選択肢に無くても（古い URL や、候補から消えた値）検索の条件として示す
    const missing =
      filter.value !== "" && !filter.options.some((option) => option.value === filter.value);
    return (
      <CompactSelect
        data-column-filter
        data-active={isFilterActive(filter) || undefined}
        aria-label={ariaLabel}
        dense
        wrapperClassName={filterWidthClass}
        className={`w-full ${filterActiveClass}`}
        value={filter.value}
        onChange={(event) => filter.onChange(event.target.value)}
      >
        <option value="">すべて</option>
        {missing && <option value={filter.value}>{filter.missingLabel ?? filter.value}</option>}
        {filter.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </CompactSelect>
    );
  }
  if (filter.kind === "combobox") return <ComboboxFilterField filter={filter} label={ariaLabel} />;
  return <TextFilterField label={ariaLabel} value={filter.value} onChange={filter.onChange} />;
};

// 候補の id と入力した文字を1つの欄の値で見分けるための接頭辞
const ID_VALUE = "id:";
const TEXT_VALUE = "text:";
const ALL_OPTION = { value: "", label: "すべて" };

/** 候補を出す検索欄。候補を選ぶと id で、文字を入れて確定すると部分一致で検索する */
const ComboboxFilterField: React.FC<{
  filter: Extract<ColumnFilter, { kind: "combobox" }>;
  label: string;
}> = ({ filter, label }) => {
  const { selectedId, value: text } = filter;
  const options = [
    ALL_OPTION,
    ...filter.options.map((option) => ({ value: ID_VALUE + option.value, label: option.label })),
  ];
  if (selectedId && !filter.options.some((option) => option.value === selectedId)) {
    options.push({ value: ID_VALUE + selectedId, label: filter.missingLabel });
  }
  if (text) options.push({ value: TEXT_VALUE + text, label: text });
  return (
    <ComboboxField
      size="sm"
      search
      aria-label={label}
      placeholder="検索"
      className={filterWidthClass}
      triggerProps={{
        className: filterActiveClass,
        "data-column-filter": true,
        "data-active": isFilterActive(filter) || undefined,
      }}
      options={options}
      value={selectedId ? ID_VALUE + selectedId : text ? TEXT_VALUE + text : ""}
      onChange={(next) => {
        if (next.startsWith(ID_VALUE)) filter.onSelect(next.slice(ID_VALUE.length));
        else if (next.startsWith(TEXT_VALUE)) filter.onChange(next.slice(TEXT_VALUE.length));
        else filter.onChange("");
      }}
      onCreate={filter.onChange}
    />
  );
};

/** URL の値が外から変わったとき（解除など）は入力欄も合わせる */
const TextFilterField: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ label, value, onChange }) => {
  const [text, setText] = useState(value);
  const [composing, setComposing] = useState(false);
  // 自分が送った値が URL に戻ってきたときは入力欄を書き換えない（入力途中の末尾の空白を消さない）
  const sentRef = useRef(value);
  // onChange は描画のたびに作り直されるので、待ち時間をやり直さないよう最新のものを参照する
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (value === sentRef.current) return;
    sentRef.current = value;
    setText(value);
  }, [value]);

  useEffect(() => {
    const trimmed = text.trim();
    // 確定（compositionend）で text が更新されてから待ち始める
    if (composing || trimmed === value) return;
    const timer = setTimeout(() => {
      sentRef.current = trimmed;
      onChangeRef.current(trimmed);
    }, FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, value, composing]);

  return (
    <input
      data-column-filter
      type="search"
      // サーバーが受け付ける長さ。超えると取得が失敗する
      maxLength={200}
      aria-label={label}
      placeholder="検索"
      data-active={Boolean(value) || undefined}
      className={`${filterFieldBaseClass} ${focusRingClass} ${filterWidthClass} ${filterActiveClass}`}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onCompositionStart={() => setComposing(true)}
      onCompositionEnd={(e) => {
        setComposing(false);
        setText(e.currentTarget.value);
      }}
    />
  );
};
