import {
  endpointLabel,
  TEST_PROGRESS_LABELS,
  TEST_RESULT_LABELS,
  type TestMatrixCell,
  type TestMatrixResponse,
  type TestResult,
  testProgressValues,
  testResultValues,
  UNASSIGNED_ASSIGNEE,
} from "@riskarm/shared";
import { ListRestart } from "lucide-react";
import { parseAsStringLiteral, useQueryState, useQueryStates } from "nuqs";
import type React from "react";
import { memo, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { EmptyState } from "../../../shared/components/empty-state";
import { ErrorState } from "../../../shared/components/error-state";
import { Legend, type LegendEntry } from "../../../shared/components/legend";
import { useLiveStatus } from "../../../shared/components/live-status";
import { SegmentedControl } from "../../../shared/components/segmented-control";
import { ShortcutHint } from "../../../shared/components/shortcut-hint";
import { SkeletonBlock } from "../../../shared/components/skeleton";
import {
  TableScroll,
  TableToolbar,
  ToolbarGroup,
  ToolbarGroups,
  ToolbarSortSelect,
} from "../../../shared/components/table";
import { ProgressMark, ResultSwatch } from "../../../shared/components/test-status";
import {
  RESORT_UNNEEDED_REASON,
  sortByCountsDesc,
  useFrozenOrder,
} from "../../../shared/hooks/use-frozen-order";
import {
  type GridPosition,
  gridCellProps,
  gridHelpItems,
  useGridNavigation,
} from "../../../shared/hooks/use-grid-navigation";
import { useUserOptionsQuery } from "../../users/use-users";
import type { TestItemFields } from "../api";
import { useTestMatrixQuery, useUpdateTestItemMutation } from "../use-test-items";
import {
  STATUS_SHORTCUT_HINTS,
  statusShortcuts,
  TEST_STATUS_FILTER_PARSERS,
  TestStatusFilters,
  type TestStatusFilterValues,
} from "./test-status";

/** マトリクスの行。エンドポイントか遷移フロー */
interface MatrixRowItem {
  id: number;
  /** 行の見出しと読み上げ名。エンドポイントは「METHOD path」 */
  label: string;
  /** 見出しのツールチップ。エンドポイントはオリジンを含める */
  title: string;
  /** エンドポイントは等幅で示す */
  mono: boolean;
}

type MatrixPerspective = TestMatrixResponse["perspectives"][number];

/** 1つのマトリクスの元の値。セルの2番目は行の id */
interface MatrixGridData {
  rows: MatrixRowItem[];
  perspectives: MatrixPerspective[];
  cells: TestMatrixCell[];
}

interface MatrixView {
  rows: MatrixRowItem[];
  perspectives: MatrixPerspective[];
  /** 条件に合わないセルと、項目の無いセルは undefined */
  cellAt: (position: GridPosition) => TestMatrixCell | undefined;
  /** セルの値を next に変えたとき、表示がどうなるか */
  outcomeOf: (next: TestMatrixCell) => ChangeOutcome;
  filtering: boolean;
}

/** 見出しの高さ。見出しのセル（h-(--matrix-header-height)）と、その下にフォーカスしたセルを隠さない scroll-pt で共有する */
const MATRIX_HEADER_HEIGHT_STYLE = { "--matrix-header-height": "5rem" } as React.CSSProperties;

/**
 * 値の変更後の表示。stays: 表示されたまま / hidden: セルだけ空になる（行と列は残る）/
 * moved: 行か列が消えて隣のセルへ移る / emptied: 一致するセルが無くなる
 */
export type ChangeOutcome = "stays" | "hidden" | "moved" | "emptied";

/**
 * 条件に合うセルだけを残す。条件を選んでいる間は、合うセルが1つも無い行と列を隠す。
 * 条件が無いときは、項目の無い行も残す（網羅の抜けが見えるように）。
 */
export function buildMatrixView(data: MatrixGridData, filters: TestStatusFilterValues): MatrixView {
  const matches = ([, , , progress, result, assignee]: TestMatrixCell) =>
    (filters.progress === null || progress === filters.progress) &&
    (filters.result === null || result === filters.result) &&
    (filters.assigneeUserId === null ||
      (filters.assigneeUserId === UNASSIGNED_ASSIGNEE
        ? assignee === null
        : String(assignee) === filters.assigneeUserId));
  const filtering =
    filters.progress !== null || filters.result !== null || filters.assigneeUserId !== null;
  const visible = data.cells.filter(matches);
  const byKey = new Map(visible.map((cell) => [`${cell[1]}:${cell[2]}`, cell]));
  const rowIds = new Set(visible.map((cell) => cell[1]));
  const perspectiveIds = new Set(visible.map((cell) => cell[2]));
  const rows = filtering ? data.rows.filter((row) => rowIds.has(row.id)) : data.rows;
  const perspectives = filtering
    ? data.perspectives.filter((perspective) => perspectiveIds.has(perspective.id))
    : data.perspectives;
  return {
    rows,
    perspectives,
    filtering,
    outcomeOf: (next) => {
      if (matches(next)) return "stays";
      const rest = visible.filter((cell) => cell[0] !== next[0]);
      if (rest.length === 0) return "emptied";
      const rowRemains = rest.some((cell) => cell[1] === next[1]);
      const colRemains = rest.some((cell) => cell[2] === next[2]);
      return rowRemains && colRemains ? "hidden" : "moved";
    },
    cellAt: ({ row, col }) => {
      const rowItem = rows[row];
      const perspective = perspectives[col];
      return rowItem && perspective ? byKey.get(`${rowItem.id}:${perspective.id}`) : undefined;
    },
  };
}

const hasGrid = (view: MatrixView | undefined) =>
  view !== undefined && view.rows.length > 0 && view.perspectives.length > 0;

/** endpoint は元の行の順（エンドポイントは既定の並び、遷移フローは作成の順） */
type RowSort = "endpoint" | "result";

/** セルに表示する値。1つのセルで1つの意味だけを表す */
const CELL_SHOW_VALUES = ["result", "progress"] as const;
type CellShow = (typeof CELL_SHOW_VALUES)[number];
const cellShowParser = parseAsStringLiteral(CELL_SHOW_VALUES).withDefault("result");
const CELL_SHOW_OPTIONS = [
  { value: "result", label: "結果" },
  { value: "progress", label: "進捗" },
] as const;
/** 結果の重い順で先に比べる結果 */
const SEVERE_RESULTS: readonly TestResult[] = ["VULNERABLE", "SUSPICIOUS"];
const NO_ROWS: MatrixRowItem[] = [];

/**
 * 1つのマトリクスの、条件と並び順を適用した表示。並びは値の変更では動かさず、refresh で合わせる
 */
function useOrderedView(
  data: MatrixGridData | undefined,
  filters: TestStatusFilterValues,
  rowSort: RowSort,
) {
  // 元の行の順のまま条件に合うセルを残した表示。並べる行と、表示している行の判定に使う
  const unsorted = useMemo(
    () => (data ? buildMatrixView(data, filters) : undefined),
    [data, filters],
  );
  // 表示しているセルの結果の件数で並べた行。条件に合わず隠れた行は元の順で後ろに置く
  const sortedRows = useMemo(() => {
    if (rowSort === "endpoint" || !data || !unsorted) return null;
    const counts = new Map(
      unsorted.rows.map((rowItem, row) => [
        rowItem.id,
        SEVERE_RESULTS.map(
          (result) =>
            unsorted.perspectives.filter((_, col) => unsorted.cellAt({ row, col })?.[4] === result)
              .length,
        ),
      ]),
    );
    return [
      ...sortByCountsDesc(unsorted.rows, (rowItem) => counts.get(rowItem.id) ?? []),
      ...data.rows.filter((rowItem) => !counts.has(rowItem.id)),
    ];
  }, [rowSort, data, unsorted]);
  // 隠れた行の位置は、並べ直す必要の判定に使わない
  const isShown = useMemo(() => {
    const shown = new Set(unsorted?.rows.map((rowItem) => rowItem.id));
    return (rowItem: MatrixRowItem) => !unsorted || shown.has(rowItem.id);
  }, [unsorted]);
  const { ordered, stale, refresh } = useFrozenOrder(
    data?.rows ?? NO_ROWS,
    sortedRows,
    [rowSort, filters.progress, filters.result, filters.assigneeUserId, Boolean(data)].join("|"),
    isShown,
  );
  const view = useMemo(
    () => (data ? buildMatrixView({ ...data, rows: ordered }, filters) : undefined),
    [data, ordered, filters],
  );
  return { view, stale, refresh };
}

interface TestMatrixProps {
  domainId: number;
  /** 削除済みのドメインでは値を変えさせない */
  readOnly: boolean;
  /** パネルで開いている診断項目 */
  selectedId: number | null;
  onOpen: (testItemId: number) => void;
}

/**
 * エンドポイント × 診断観点と、遷移フロー × 診断観点の診断項目の2つのマトリクス。
 * セルには結果か進捗の選んだ方を示し、表示の切替・並び順・条件は両方のマトリクスに適用する
 */
export const TestMatrix: React.FC<TestMatrixProps> = ({
  domainId,
  readOnly,
  selectedId,
  onOpen,
}) => {
  const query = useTestMatrixQuery(domainId);
  const users = useUserOptionsQuery();
  const [filters, setFilters] = useQueryStates(TEST_STATUS_FILTER_PARSERS);
  const mutation = useUpdateTestItemMutation(domainId);
  const [rowSort, setRowSort] = useState<RowSort>("endpoint");
  const [show, setShow] = useQueryState("show", cellShowParser);

  const grids = useMemo(
    () =>
      query.data && {
        endpoint: {
          rows: query.data.endpoints.map((endpoint) => ({
            id: endpoint.id,
            label: `${endpoint.method} ${endpoint.path}`,
            title: endpointLabel(endpoint),
            mono: true,
          })),
          perspectives: query.data.perspectives,
          cells: query.data.cells,
        },
        flow: {
          rows: query.data.flows.map((flow) => ({
            id: flow.id,
            label: flow.name,
            title: flow.name,
            mono: false,
          })),
          perspectives: query.data.flowPerspectives,
          cells: query.data.flowCells,
        },
      },
    [query.data],
  );
  const endpointGrid = useOrderedView(grids?.endpoint, filters, rowSort);
  const flowGrid = useOrderedView(grids?.flow, filters, rowSort);

  const userNames = useMemo(
    () => new Map((users.data ?? []).map((user) => [user.id, user.label])),
    [users.data],
  );
  // パネルで開いている項目の行。その行だけを描き直す
  const selectedRows = useMemo(
    () => ({
      endpoint: query.data?.cells.find((cell) => cell[0] === selectedId)?.[1],
      flow: query.data?.flowCells.find((cell) => cell[0] === selectedId)?.[1],
    }),
    [query.data, selectedId],
  );

  const { announce, region: liveStatus } = useLiveStatus();
  const clearFiltersId = useId();
  const endpointHandle = useRef<MatrixGridHandle>(null);
  const flowHandle = useRef<MatrixGridHandle>(null);
  // 並べ直した後にフォーカスを戻すマトリクス。最後にフォーカスがあった方
  const lastFocused = useRef<React.RefObject<MatrixGridHandle | null>>(endpointHandle);

  const filtering = endpointGrid.view?.filtering ?? false;
  const endpointShown = hasGrid(endpointGrid.view);
  const flowShown = hasGrid(flowGrid.view);
  const clearFilters = () => setFilters({ progress: null, result: null, assigneeUserId: null });
  // 空と分かったら、表のための表示の切替・並べ替え・凡例・キー操作を出さない。条件で 0 件のときは
  // 条件を変えられるよう条件の選択欄だけを残す。読み込み中は出しておき、空でないドメインで行の高さを変えない
  const showGridControls = !query.data || endpointShown || flowShown;
  const filteredOut = filtering && !endpointShown && !flowShown;

  /** マトリクスのセルがすべて条件から外れたとき。もう一方のマトリクスがあればそちらへ、無ければ条件を解除するボタンへ移す */
  const focusAfterEmptied = (
    other: React.RefObject<MatrixGridHandle | null>,
    otherShown: boolean,
  ) =>
    otherShown
      ? other.current?.focusActiveCell()
      : document.getElementById(clearFiltersId)?.focus();

  const gridProps = {
    readOnly,
    selectedId,
    onOpen,
    show,
    userNames,
    mutate: mutation.mutate,
    announce,
  };

  return (
    <section aria-label="診断項目" className="flex min-h-0 w-full flex-col gap-3">
      {/* マトリクスは w-fit で幅が変わるので、並び順も含めて左から並べ、マトリクスの右端から離れて浮かないようにする */}
      {(showGridControls || filtering) && (
        <TableToolbar
          start={
            <ToolbarGroups>
              {showGridControls && (
                <>
                  <ToolbarGroup>
                    <SegmentedControl
                      aria-label="セルに表示する値"
                      value={show}
                      onChange={(next) => setShow(next === "result" ? null : next)}
                      options={CELL_SHOW_OPTIONS}
                    />
                  </ToolbarGroup>
                  <ToolbarGroup>
                    <ToolbarSortSelect
                      value={rowSort}
                      onChange={(event) => setRowSort(event.target.value as RowSort)}
                    >
                      <option value="endpoint">エンドポイント順</option>
                      <option value="result">結果の重い順</option>
                    </ToolbarSortSelect>
                    <Button
                      size="sm"
                      variant="secondary"
                      outline
                      icon={ListRestart}
                      disabledReason={
                        endpointGrid.stale || flowGrid.stale ? undefined : RESORT_UNNEEDED_REASON
                      }
                      onClick={() => {
                        // 最後にいたセルへフォーカスを戻す。行が動いても、そのセルまでスクロールする
                        lastFocused.current.current?.focusActiveCell();
                        endpointGrid.refresh();
                        flowGrid.refresh();
                        announce("並べ直しました");
                      }}
                    >
                      並べ直す
                    </Button>
                  </ToolbarGroup>
                </>
              )}
              <ToolbarGroup>
                <TestStatusFilters value={filters} onChange={setFilters} />
              </ToolbarGroup>
            </ToolbarGroups>
          }
        />
      )}
      {showGridControls && (
        <Legend groups={[{ entries: show === "result" ? RESULT_LEGEND : PROGRESS_LEGEND }]} />
      )}

      {!query.data && query.error ? (
        <ErrorState
          title="診断項目を取得できませんでした"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      ) : !endpointGrid.view || !flowGrid.view ? (
        <SkeletonBlock />
      ) : (
        <div className="flex flex-col gap-8">
          {filteredOut && (
            <EmptyState
              message="条件に一致する診断項目はありません。"
              action={
                <Button
                  id={clearFiltersId}
                  variant="secondary"
                  size="sm"
                  outline
                  icon={ActionIcons.close}
                  onClick={clearFilters}
                >
                  条件を解除
                </Button>
              }
            />
          )}
          {/* 条件で空になったマトリクスは描かない。フォーカスの移し先を決めるため、部品は残す */}
          <MatrixGrid
            {...gridProps}
            handleRef={endpointHandle}
            onFocusIn={() => {
              lastFocused.current = endpointHandle;
            }}
            label="診断項目マトリクス"
            rowHeader="エンドポイント"
            selectedRowId={selectedRows.endpoint}
            view={endpointGrid.view}
            empty={
              filtering
                ? null
                : grids?.endpoint.rows.length === 0
                  ? "エンドポイントはまだありません。"
                  : "診断項目はまだありません。"
            }
            otherHasCells={flowShown}
            onEmptied={() => focusAfterEmptied(flowHandle, flowShown)}
          />
          <MatrixGrid
            {...gridProps}
            handleRef={flowHandle}
            onFocusIn={() => {
              lastFocused.current = flowHandle;
            }}
            label="遷移フローの診断項目マトリクス"
            rowHeader="遷移フロー"
            selectedRowId={selectedRows.flow}
            view={flowGrid.view}
            empty={
              filtering
                ? null
                : grids?.flow.rows.length === 0
                  ? "遷移フローはまだありません。"
                  : "遷移フローの診断項目はまだありません。"
            }
            otherHasCells={endpointShown}
            onEmptied={() => focusAfterEmptied(endpointHandle, endpointShown)}
          />
        </div>
      )}
      {showGridControls && (
        <ShortcutHint
          featured={(readOnly ? READ_ONLY_HINT : EDIT_HINT).featured}
          shortcuts={(readOnly ? READ_ONLY_HINT : EDIT_HINT).shortcuts}
        />
      )}
      {liveStatus}
    </section>
  );
};

const ACTIVATE_LABEL = "パネルで開く";
/** 2つのマトリクスに共通のキー操作のヒント。一覧に出すキーと名前だけを使うので、run は何もしない */
const EDIT_HINT = gridHelpItems({
  activateLabel: ACTIVATE_LABEL,
  hintShortcuts: STATUS_SHORTCUT_HINTS,
  shortcuts: statusShortcuts(() => {}),
});
const READ_ONLY_HINT = gridHelpItems({ activateLabel: ACTIVATE_LABEL });

interface MatrixGridHandle {
  focusActiveCell: () => void;
}

/** emptied の知らせ方は、もう一方のマトリクスにセルが残るかで変える */
const OUTCOME_SUFFIX: Record<Exclude<ChangeOutcome, "emptied">, string> = {
  stays: "",
  hidden: "。条件から外れました",
  moved: "。条件から外れたため、隣のセルへ移動しました",
};

interface MatrixGridProps {
  /** 表の読み上げ名 */
  label: string;
  /** 行の見出しの列の名前 */
  rowHeader: string;
  view: MatrixView;
  /** 行か列が無いときの表示。null は何も描かない（条件で空になったとき） */
  empty: string | null;
  /** もう一方のマトリクスに条件に合うセルがあるか。このマトリクスが空になったときの知らせ方を変える */
  otherHasCells: boolean;
  /** フォーカスしていたセルが条件から外れ、マトリクスが空になったとき */
  onEmptied: () => void;
  onFocusIn: () => void;
  handleRef: React.Ref<MatrixGridHandle>;
  readOnly: boolean;
  selectedId: number | null;
  /** selectedId の項目の行。無ければ undefined */
  selectedRowId: number | undefined;
  onOpen: (testItemId: number) => void;
  show: CellShow;
  userNames: ReadonlyMap<number, string>;
  mutate: ReturnType<typeof useUpdateTestItemMutation>["mutate"];
  announce: (text: string) => void;
}

/** 1つのマトリクス。キー操作はマトリクスごとに持ち、Tab でマトリクスの間を移る */
const MatrixGrid: React.FC<MatrixGridProps> = ({
  label,
  rowHeader,
  view,
  empty,
  otherHasCells,
  onEmptied,
  onFocusIn,
  handleRef,
  readOnly,
  selectedId,
  selectedRowId,
  onOpen,
  show,
  userNames,
  mutate,
  announce,
}) => {
  const rowKeys = useMemo(() => view.rows.map((rowItem) => rowItem.id), [view]);
  const colKeys = useMemo(() => view.perspectives.map((perspective) => perspective.id), [view]);
  // 値の変更でセルが消えるときは、その結果まで含めて update が1つの文で読み上げる
  const announcedFocusLoss = useRef(false);
  const emptiedMessage = otherHasCells
    ? "この表に条件に一致する診断項目がなくなりました"
    : "条件に一致する診断項目がなくなりました";

  const update = (position: GridPosition, patch: Partial<TestItemFields>, actionLabel: string) => {
    const cell = view.cellAt(position);
    if (!cell) {
      announce("このセルには項目がありません");
      return;
    }
    mutate({ id: cell[0], patch });
    const next: TestMatrixCell = [
      cell[0],
      cell[1],
      cell[2],
      patch.progress ?? cell[3],
      patch.result ?? cell[4],
      cell[5],
    ];
    const outcome = view.outcomeOf(next);
    announcedFocusLoss.current = outcome === "moved" || outcome === "emptied";
    announce(
      `${actionLabel}にしました${outcome === "emptied" ? `。${emptiedMessage}` : OUTCOME_SUFFIX[outcome]}`,
    );
  };
  const grid = useGridNavigation({
    rowKeys,
    colKeys,
    activateLabel: ACTIVATE_LABEL,
    hintShortcuts: readOnly ? [] : STATUS_SHORTCUT_HINTS,
    onActivate: (position) => {
      const cell = view.cellAt(position);
      if (cell) onOpen(cell[0]);
    },
    shortcuts: readOnly ? [] : statusShortcuts(update),
    onFocusLost: (reason) => {
      if (reason === "emptied") onEmptied();
      if (announcedFocusLoss.current) {
        announcedFocusLoss.current = false;
        return;
      }
      announce(
        reason === "moved" ? "項目が条件から外れたため、隣のセルへ移動しました" : emptiedMessage,
      );
    },
  });
  useImperativeHandle(handleRef, () => ({ focusActiveCell: grid.focusActiveCell }), [grid]);

  if (!hasGrid(view)) {
    return empty === null ? null : <EmptyState message={empty} />;
  }
  return (
    // 固定した見出しの下にフォーカスしたセルが隠れないよう、見出しの大きさだけ scroll-padding を取る
    <TableScroll
      className="max-h-table w-fit max-w-full scroll-pt-(--matrix-header-height) scroll-pl-64 overflow-auto border border-border"
      style={MATRIX_HEADER_HEIGHT_STYLE}
    >
      {/* WAI-ARIA の grid パターン。キー操作は useGridNavigation が、セルのクリックは table でまとめて受ける */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: キー操作は gridProps の onKeyDown で受ける */}
      <table
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: 表を grid として操作させる
        role="grid"
        aria-label={label}
        className="border-separate border-spacing-0 text-sm"
        {...grid.gridProps}
        onFocus={(event) => {
          grid.gridProps.onFocus(event);
          onFocusIn();
        }}
        onClick={(event) => {
          const id = (event.target as Element)
            .closest("[data-test-item-id]")
            ?.getAttribute("data-test-item-id");
          if (id) onOpen(Number(id));
        }}
      >
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 left-0 z-20 h-(--matrix-header-height) w-64 min-w-64 max-w-64 border-r border-b border-border bg-surface-raised px-3 py-2 text-left align-bottom font-medium text-text-secondary"
            >
              {rowHeader}
            </th>
            {view.perspectives.map((perspective) => (
              <th
                key={perspective.id}
                scope="col"
                title={`${perspective.category} / ${perspective.title}`}
                className="sticky top-0 z-10 h-(--matrix-header-height) border-b border-border bg-surface-raised px-1 py-2 align-bottom font-medium text-text-secondary"
              >
                <span className="line-clamp-3 w-16 text-xs break-phrase">{perspective.title}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.rows.map((rowItem, row) => (
            <MatrixRow
              key={rowItem.id}
              view={view}
              rowItem={rowItem}
              row={row}
              activeCol={grid.activeCell.row === row ? grid.activeCell.col : null}
              selectedId={rowItem.id === selectedRowId ? selectedId : null}
              show={show}
              userNames={userNames}
            />
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
};

interface MatrixRowProps {
  view: MatrixView;
  rowItem: MatrixRowItem;
  row: number;
  /** この行にある Tab で入るセルの列。無ければ null */
  activeCol: number | null;
  /** この行にあるパネルで開いている項目。無ければ null */
  selectedId: number | null;
  show: CellShow;
  userNames: ReadonlyMap<number, string>;
}

/**
 * 1 行のセル。セルの数が多い（100 エンドポイント × 100 を超える診断観点）ので、行とセルを memo にし、
 * フォーカスの移動では Tab で入るセルが変わった行とセルだけを描き直す
 */
const MatrixRow = memo<MatrixRowProps>(
  ({ view, rowItem, row, activeCol, selectedId, show, userNames }) => (
    <tr>
      <th
        scope="row"
        title={rowItem.title}
        className="sticky left-0 z-10 w-64 min-w-64 max-w-64 border-r border-border bg-surface-raised px-3 py-1 text-left font-normal"
      >
        <span
          className={`block truncate text-text-primary ${rowItem.mono ? "font-mono text-xs" : ""}`}
        >
          {rowItem.label}
        </span>
      </th>
      {view.perspectives.map((perspective, col) => {
        const cell = view.cellAt({ row, col });
        return (
          <MatrixCell
            key={perspective.id}
            row={row}
            col={col}
            tabbable={col === activeCol}
            rowItem={rowItem}
            perspective={perspective}
            cell={cell}
            assignee={cell?.[5] == null ? undefined : userNames.get(cell[5])}
            selected={cell !== undefined && cell[0] === selectedId}
            show={show}
          />
        );
      })}
    </tr>
  ),
);

interface MatrixCellProps {
  row: number;
  col: number;
  tabbable: boolean;
  rowItem: MatrixRowItem;
  perspective: MatrixPerspective;
  cell: TestMatrixCell | undefined;
  assignee: string | undefined;
  selected: boolean;
  show: CellShow;
}

const MatrixCell = memo<MatrixCellProps>(
  ({ row, col, tabbable, rowItem, perspective, cell, assignee, selected, show }) => (
    // tabIndex は gridCellProps が付け、キー操作とクリックは table が受ける。
    // 暗黙のロールが cell のままの支援技術があるので gridcell を明示する
    // biome-ignore lint/a11y/useFocusableInteractive: tabIndex は gridCellProps で付ける
    <td
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: grid パターンのセル
      role="gridcell"
      {...gridCellProps(row, col, tabbable)}
      aria-label={`${perspective.title} ${rowItem.label}: ${
        cell
          ? `結果 ${TEST_RESULT_LABELS[cell[4]]}、進捗 ${TEST_PROGRESS_LABELS[cell[3]]}${assignee ? `、担当者 ${assignee}` : ""}`
          : "項目なし"
      }`}
      aria-selected={selected}
      // パネルを開く項目と、パネルを閉じたときに戻るフォーカスの先（別の画面から開いたとき）
      data-test-item-id={cell?.[0]}
      className={`p-0.5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset aria-selected:outline-2 aria-selected:outline-dashed aria-selected:outline-text-primary aria-selected:-outline-offset-4 ${cell ? "cursor-pointer" : ""}`}
    >
      {cell && <MatrixCellMark cell={cell} show={show} />}
    </td>
  ),
);

/** セルの見た目。読み上げ名はセルの aria-label に持たせる */
const MatrixCellMark: React.FC<{ cell: TestMatrixCell; show: CellShow }> = ({ cell, show }) => (
  <span
    aria-hidden="true"
    data-cell-value={show === "result" ? cell[4] : cell[3]}
    className="mx-auto flex size-9 items-center justify-center"
  >
    {show === "result" ? (
      <ResultSwatch result={cell[4]} size="cell" />
    ) : (
      <ProgressMark progress={cell[3]} size="cell" />
    )}
  </span>
);

const RESULT_LEGEND: LegendEntry[] = testResultValues.map((result) => ({
  key: result,
  mark: <ResultSwatch result={result} size="legend" />,
  label: TEST_RESULT_LABELS[result],
}));

const PROGRESS_LEGEND: LegendEntry[] = testProgressValues.map((progress) => ({
  key: progress,
  mark: <ProgressMark progress={progress} size="legend" />,
  label: TEST_PROGRESS_LABELS[progress],
}));
