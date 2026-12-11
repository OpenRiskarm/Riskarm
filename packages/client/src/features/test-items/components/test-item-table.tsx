import {
  type SortOrder,
  type TestItemListItem,
  type TestProgress,
  type TestResult,
  UNASSIGNED_ASSIGNEE,
} from "@riskarm/shared";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { parseAsInteger, parseAsString, useQueryStates } from "nuqs";
import type React from "react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TestItemFilters } from "../../../shared/api/list-filters";
import {
  BulkActionBar,
  bulkActionDisabledReason,
} from "../../../shared/components/bulk-action-bar";
import { Button } from "../../../shared/components/button";
import {
  createDataColumnHelper,
  DataTable,
  isOutOfRangePage,
  missingOptionLabel,
  shortColumnClass,
  wideTruncatedColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { CompactSelect } from "../../../shared/components/field";
import { useLiveStatus } from "../../../shared/components/live-status";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../../shared/components/menu";
import { DetailTitleLink, findPanelLink } from "../../../shared/components/panel-link";
import { panelSiblings } from "../../../shared/components/side-panel";
import { Skeleton } from "../../../shared/components/skeleton";
import { ProgressLabel, ResultLabel } from "../../../shared/components/test-status";
import { domainPaths } from "../../../shared/domain-outlet";
import { useListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { useEndpointOptionsQuery } from "../../endpoints/use-endpoints";
import { useFlowsQuery } from "../../flows/use-flows";
import { usePerspectiveOptionsQuery } from "../../perspectives/use-perspectives";
import { assigneeIdOf, assigneeOptions, assigneeValue } from "../../users/assignee-options";
import { useUserOptionsQuery } from "../../users/use-users";
import type { TestItemFields } from "../api";
import {
  ENDPOINT_PREFIX,
  FLOW_PREFIX,
  perspectiveColumnMeta,
  TargetCell,
  targetFilterOptions,
  targetIdOf,
  targetText,
} from "../test-item-target";
import {
  bulkUndoRequests,
  testItemBulkToast,
  useBulkUpdateTestItemsMutation,
  useDomainTestItemsQuery,
  useUndoBulkUpdateMutation,
  useUpdateTestItemMutation,
} from "../use-test-items";
import { TEST_PANEL_PARAM, TestItemPanel, useTestPanel } from "./test-item-panel";
import {
  OptionList,
  PROGRESS_OPTIONS,
  RESULT_OPTIONS,
  TEST_STATUS_FILTER_PARSERS,
  type TestStatusFilterValues,
} from "./test-status";

const SORT_KEYS = [
  "endpoint",
  "perspective",
  "progress",
  "result",
  "assignee",
  "updatedAt",
] as const;
// マトリクスと同じく、エンドポイントごとに診断観点を並べる
const DEFAULT_SORT: { sort: (typeof SORT_KEYS)[number]; order: SortOrder } = {
  sort: "endpoint",
  order: "asc",
};

const FILTER_PARSERS = {
  ...TEST_STATUS_FILTER_PARSERS,
  /** 対象の検索欄。エンドポイントと遷移フローのどちらか一方を指定する */
  endpoint: parseAsInteger,
  flow: parseAsInteger,
  perspective: parseAsInteger,
  /** 担当者名の部分一致。候補から選んだ担当者（assigneeUserId）とは同時に指定しない */
  assignee: parseAsString,
  // 条件を変えたときに同じ URL の更新で1ページ目へ戻すため、useListParams と同じ page も持つ
  page: parseAsInteger,
};

/** 選択肢の API（id と表示名）を検索欄の選択肢にする */
const toFilterOption = (option: { id: number; label: string }) => ({
  value: String(option.id),
  label: option.label,
});

const positiveOrUndefined = (value: number | null) =>
  value !== null && value > 0 ? value : undefined;

function toApiFilters(
  filters: TestStatusFilterValues & {
    endpoint: number | null;
    flow: number | null;
    perspective: number | null;
    assignee: string | null;
  },
): TestItemFilters {
  const endpointId = positiveOrUndefined(filters.endpoint);
  const result: TestItemFilters = {
    progress: filters.progress ?? undefined,
    result: filters.result ?? undefined,
    // URL の値は parser が正の整数か "none" に限っている
    assigneeUserId:
      filters.assigneeUserId === null
        ? undefined
        : (assigneeIdOf(filters.assigneeUserId) ?? UNASSIGNED_ASSIGNEE),
    // URL に id と名前の両方を書いたときは id だけを条件にする
    assignee: (filters.assigneeUserId === null && filters.assignee) || undefined,
    endpointId,
    // 両方を書いた URL では、検索欄の表示と同じくエンドポイントだけを条件にする（両方を送ると必ず0件になる）
    flowId: endpointId === undefined ? positiveOrUndefined(filters.flow) : undefined,
    perspectiveId: positiveOrUndefined(filters.perspective),
  };
  // 指定していない条件はキャッシュのキーにも API にも含めない
  return Object.fromEntries(
    Object.entries(result).filter(([, value]) => value !== undefined),
  ) as TestItemFilters;
}

const NO_ITEMS: TestItemListItem[] = [];
const TABLE_LABEL = "診断項目一覧";

const rowSummary = (item: TestItemListItem) => `${item.perspective.title} ${targetText(item)}`;

/**
 * 閉じた選択欄で値を順に変えるキー。押すたびに change が起こるので、そのたびには保存しない。
 * arrow は keydown の既定の動作で、character は Chromium の Windows / Linux では別のタスクの keypress で値が変わる
 */
const BROWSE_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

function browseKind(event: React.KeyboardEvent): "arrow" | "character" | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (BROWSE_KEYS.has(event.key)) return "arrow";
  return event.key.length === 1 && event.key !== " " ? "character" : null;
}

interface CellSelectProps {
  "aria-label": string;
  value: string;
  /** 値ごとの色と形。渡すと、閉じている間の値を表の外の値の表示（StatusLabel）と同じ色と形で示す */
  marks?: readonly { value: string; icon: LucideIcon; tone: string }[];
  onCommit: (value: string) => void;
  onFocus: () => void;
  /** フォーカスがほかの要素へ移ったとき。行ごと消えて外れたときは呼ばない */
  onLeave: () => void;
  children: React.ReactNode;
}

/**
 * 表のセルの中の選択欄。マウスや一覧（Space / Alt+↓ で開く）で選んだ値はすぐ保存する。
 * 閉じたままキーで値を変えたときは、Enter かフォーカスが外れた時点で1回だけ保存する。
 * Enter は保存し、Esc は元の値に戻す。どちらもフォーカスは選択欄に残す
 */
const CellSelect: React.FC<CellSelectProps> = ({
  value,
  marks,
  onCommit,
  onLeave,
  children,
  ...props
}) => {
  const [draft, setDraftState] = useState<string | null>(null);
  // Esc で戻した直後の blur でも保存しないよう、描画を待たずに読める値を持つ
  const draftRef = useRef<string | null>(null);
  const setDraft = (next: string | null) => {
    draftRef.current = next;
    setDraftState(next);
  };
  const browsing = useRef(false);
  const keyCounter = useRef(0);
  const commit = () => {
    const pending = draftRef.current;
    setDraft(null);
    if (pending !== null && pending !== value) onCommit(pending);
  };
  const shown = draft ?? value;
  const mark = marks?.find((option) => option.value === shown);
  return (
    // 値のアイコンの左端を列の見出しにそろえるよう、枠（1px）と左の余白（8px）の分だけ左へずらす
    <div className={`relative -ml-2.25 w-fit ${mark?.tone ?? ""}`}>
      {mark && (
        <mark.icon
          className="pointer-events-none absolute top-1/2 left-2.25 z-10 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
      )}
      <CompactSelect
        {...props}
        // 行ごとに枠が並ばないよう、枠と背景はホバーとフォーカスのときだけ出す。
        // フォーカスの枠は隣のセルに重ならないよう内側に描く。
        // アイコン（16px）と間（6px）の分だけ文字を右へ寄せ、StatusLabel と同じ並びと色にする（外側の色を欄の既定の文字の色より優先する）。
        // 開いた一覧の選択肢は本文の色で出す
        insetFocusRing
        className={`${mark ? `pl-7.5 font-semibold text-current! [&>option]:font-normal [&>option]:text-text-primary` : ""} [&:not(:hover,:focus)]:border-transparent [&:not(:hover,:focus)]:bg-transparent`}
        value={shown}
        onMouseDown={() => {
          browsing.current = false;
        }}
        onKeyUp={() => {
          browsing.current = false;
        }}
        onKeyDown={(event) => {
          const kind = browseKind(event);
          browsing.current = kind !== null;
          const keyCount = ++keyCounter.current;
          // 矢印は macOS では一覧を開き、keyup がページに届かない。一覧で選んだ change まで残らないよう、
          // このタスクの間だけ有効にする。文字キーは一覧を開かないので keyup で解除する
          if (kind === "arrow") {
            // 後のキーが立てたフラグは消さない
            setTimeout(() => {
              if (keyCounter.current === keyCount) browsing.current = false;
            });
          }
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            // 開いているパネルを閉じず、行の選択も解除しない
            event.preventDefault();
            setDraft(null);
          }
        }}
        onChange={(event) => {
          const next = event.target.value;
          if (browsing.current) {
            setDraft(next);
            return;
          }
          setDraft(null);
          if (next !== value) onCommit(next);
        }}
        onBlur={(event) => {
          commit();
          if (event.currentTarget.isConnected) onLeave();
        }}
      >
        {children}
      </CompactSelect>
    </div>
  );
};

interface TestItemTableProps {
  domainId: number;
  /** 値の変更・一括変更をさせない（削除済みのドメインなど） */
  readOnly: boolean;
  /** 右下の帯に置く作成の操作 */
  createAction?: React.ReactNode;
}

/**
 * ドメインの診断項目の一覧。進捗・結果・担当は表の中で変えられ、選んだ行の値をまとめて変えられる。
 * 行の余白を押すとパネルで開き、診断観点のリンクで詳細ページへ移る
 */
export const TestItemTable: React.FC<TestItemTableProps> = ({
  domainId,
  readOnly,
  createAction,
}) => {
  const panel = useTestPanel();
  const openId = panel.id;
  const list = useListParams(SORT_KEYS, DEFAULT_SORT);
  const [filterState, setFilterState] = useQueryStates(FILTER_PARSERS);
  const filters = useMemo(() => toApiFilters(filterState), [filterState]);
  const query = useDomainTestItemsQuery(domainId, list.params, filters);
  const users = useUserOptionsQuery();
  const endpointOptions = useEndpointOptionsQuery(domainId);
  const flowOptions = useFlowsQuery(domainId);
  const perspectiveOptions = usePerspectiveOptionsQuery(domainId);
  const mutation = useUpdateTestItemMutation(domainId);
  const { announce, region: liveStatus } = useLiveStatus();

  const setFilters = (next: Omit<Partial<typeof filterState>, "page">) =>
    setFilterState({ ...next, page: null });

  const userNames = useMemo(
    () => new Map((users.data ?? []).map((user) => [user.id, user.label])),
    [users.data],
  );

  // フォーカスがある選択欄の行。取り直しで行ごと消えたときに、フォーカスを移す先を決める
  const editingRowRef = useRef<number | null>(null);

  const columns = useMemo(() => {
    const helper = createDataColumnHelper<TestItemListItem>();
    const shortColumnMeta = { className: shortColumnClass };
    const userOptions = assigneeOptions(users.data ?? []);
    const update = (item: TestItemListItem, patch: Partial<TestItemFields>) =>
      mutation.mutate({ id: item.id, patch });
    return [
      helper.accessor((item) => item.perspective.title, {
        id: "perspective",
        header: "診断観点",
        meta: perspectiveColumnMeta,
        cell: ({ row: { original: item } }) => (
          <DetailTitleLink
            to={domainPaths.testItem(item.domainId, item.id)}
            param={TEST_PANEL_PARAM}
            id={item.id}
          >
            {item.perspective.title}
          </DetailTitleLink>
        ),
      }),
      helper.accessor(targetText, {
        id: "endpoint",
        header: "対象",
        meta: wideTruncatedColumnMeta,
        cell: ({ row: { original: item } }) => <TargetCell item={item} />,
      }),
      helper.accessor("progress", {
        id: "progress",
        header: "進捗",
        meta: shortColumnMeta,
        cell: ({ row: { original: item } }) =>
          readOnly ? (
            <ProgressLabel progress={item.progress} />
          ) : (
            <CellSelect
              onFocus={() => {
                editingRowRef.current = item.id;
              }}
              onLeave={() => {
                editingRowRef.current = null;
              }}
              aria-label={`${rowSummary(item)} の進捗`}
              value={item.progress}
              marks={PROGRESS_OPTIONS}
              onCommit={(next) => update(item, { progress: next as TestProgress })}
            >
              <OptionList options={PROGRESS_OPTIONS} />
            </CellSelect>
          ),
      }),
      helper.accessor("result", {
        id: "result",
        header: "結果",
        meta: shortColumnMeta,
        cell: ({ row: { original: item } }) =>
          readOnly ? (
            <ResultLabel result={item.result} />
          ) : (
            <CellSelect
              onFocus={() => {
                editingRowRef.current = item.id;
              }}
              onLeave={() => {
                editingRowRef.current = null;
              }}
              aria-label={`${rowSummary(item)} の結果`}
              value={item.result}
              marks={RESULT_OPTIONS}
              onCommit={(next) => update(item, { result: next as TestResult })}
            >
              <OptionList options={RESULT_OPTIONS} />
            </CellSelect>
          ),
      }),
      helper.accessor("assigneeUserId", {
        id: "assignee",
        header: "担当者",
        meta: shortColumnMeta,
        cell: ({ row: { original: item } }) =>
          readOnly ? (
            item.assigneeUserId === null ? (
              <span className="text-text-secondary">未割当</span>
            ) : (
              (userNames.get(item.assigneeUserId) ?? item.assignee?.username)
            )
          ) : (
            <CellSelect
              onFocus={() => {
                editingRowRef.current = item.id;
              }}
              onLeave={() => {
                editingRowRef.current = null;
              }}
              aria-label={`${rowSummary(item)} の担当者`}
              value={assigneeValue(item.assigneeUserId)}
              onCommit={(next) => update(item, { assigneeUserId: assigneeIdOf(next) })}
            >
              {/* 選択肢の取得前や、選択肢に無い担当者でも今の値を表示する */}
              {item.assigneeUserId !== null && !userNames.has(item.assigneeUserId) && (
                <option value={String(item.assigneeUserId)}>
                  {item.assignee?.username ?? item.assigneeUserId}
                </option>
              )}
              <OptionList options={userOptions} />
            </CellSelect>
          ),
      }),
      helper.accessor("updatedAt", {
        id: "updatedAt",
        header: "更新日時",
        // パネルを開いている間は隠し、行を見分ける対象の列の幅を保つ
        meta: { ...shortColumnMeta, hideWithPanel: true },
        cell: ({ getValue }) => <DateTimeText value={getValue()} />,
      }),
    ];
  }, [readOnly, mutation.mutate, users.data, userNames]);

  const items = query.data?.items ?? NO_ITEMS;
  const selectable = !readOnly;

  // 選択欄で変えた行が取り直しで一覧から外れると、選択欄と一緒にフォーカスが消える。
  // 同じ位置の行（無ければ前の行）の診断観点のリンクへ移し、行が無ければ検索欄へ移す。
  // 範囲外のページになったときは、DataTable が移した先のページの行で決める
  const correctingPage = isOutOfRangePage(query.data);
  const page = query.data?.page;
  const previousRef = useRef({ items, page });
  useLayoutEffect(() => {
    if (correctingPage) return;
    const previous = previousRef.current;
    previousRef.current = { items, page };
    const editingId = editingRowRef.current;
    if (editingId === null || items.some((item) => item.id === editingId)) return;
    editingRowRef.current = null;
    // ユーザーがほかの要素へ移したフォーカスは動かさない
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    // 前のページへ移ったときは、外れた行の直前にあたる最後の行へ移す（前のページの位置は使えない）
    const index =
      previous.page === page
        ? previous.items.findIndex((item) => item.id === editingId)
        : items.length - 1;
    const nextItem = items[Math.min(Math.max(index, 0), items.length - 1)];
    if (nextItem) {
      findPanelLink(TEST_PANEL_PARAM, nextItem.id)?.focus();
      announce("項目が一覧から外れたため、隣の項目へ移動しました");
    } else {
      document
        .querySelector<HTMLElement>(`table[aria-label="${TABLE_LABEL}"] [data-column-filter]`)
        ?.focus();
      announce("条件に一致する診断項目がなくなりました");
    }
  }, [items, page, announce, correctingPage]);

  const {
    rowSelection,
    setRowSelection,
    selectedItems,
    clearSelection,
    clearSelectionIfUnchanged,
  } = useListSelection({
    key: JSON.stringify([list.params, filters]),
    items,
    getId: (item) => item.id,
    panelOpen: openId !== null,
    announce,
  });
  const bulkUpdate = useBulkUpdateTestItemsMutation(domainId);

  return (
    <>
      <DataTable
        label={TABLE_LABEL}
        columns={columns}
        query={query}
        list={list}
        getRowId={(item) => String(item.id)}
        currentRowId={openId}
        onRowActivate={(item) => panel.open(item.id)}
        getRowLabel={rowSummary}
        emptyMessage="診断項目はまだありません。"
        errorTitle="診断項目の取得に失敗しました"
        rowSelection={selectable ? rowSelection : undefined}
        onRowSelectionChange={setRowSelection}
        columnFilters={{
          perspective: {
            kind: "select",
            label: "診断観点",
            options: (perspectiveOptions.data ?? []).map(toFilterOption),
            missingLabel: missingOptionLabel("診断観点", perspectiveOptions),
            value: String(positiveOrUndefined(filterState.perspective) ?? ""),
            onChange: (value) => setFilters({ perspective: value ? Number(value) : null }),
          },
          endpoint: {
            kind: "select",
            label: "対象",
            options: targetFilterOptions(endpointOptions.data, flowOptions.data),
            missingLabel: missingOptionLabel("対象", {
              data: endpointOptions.data && flowOptions.data,
              isError: endpointOptions.isError || flowOptions.isError,
            }),
            value:
              filters.endpointId !== undefined
                ? `${ENDPOINT_PREFIX}${filters.endpointId}`
                : filters.flowId !== undefined
                  ? `${FLOW_PREFIX}${filters.flowId}`
                  : "",
            onChange: (value) =>
              setFilters({
                endpoint: targetIdOf(value, ENDPOINT_PREFIX),
                flow: targetIdOf(value, FLOW_PREFIX),
              }),
          },
          progress: {
            kind: "select",
            label: "進捗",
            options: PROGRESS_OPTIONS,
            value: filterState.progress ?? "",
            onChange: (value) => setFilters({ progress: (value || null) as TestProgress | null }),
          },
          result: {
            kind: "select",
            label: "結果",
            options: RESULT_OPTIONS,
            value: filterState.result ?? "",
            onChange: (value) => setFilters({ result: (value || null) as TestResult | null }),
          },
          assignee: {
            kind: "combobox",
            label: "担当者",
            options: assigneeOptions(users.data ?? []),
            missingLabel: missingOptionLabel("担当者", users),
            value: filterState.assignee ?? "",
            selectedId: filterState.assigneeUserId ?? "",
            onChange: (text) => setFilters({ assignee: text || null, assigneeUserId: null }),
            onSelect: (id) => setFilters({ assigneeUserId: id || null, assignee: null }),
          },
        }}
        toolbarStart={
          selectable ? (
            <BulkEditBar
              domainId={domainId}
              mutation={bulkUpdate}
              selectedItems={selectedItems}
              total={query.data?.total}
              loading={query.isPending}
              users={users.data ?? []}
              onClear={clearSelection}
              onApplied={clearSelectionIfUnchanged}
            />
          ) : query.data ? (
            <span className="text-sm tabular-nums text-text-secondary">{query.data.total}件</span>
          ) : (
            // 読み込み中もツールバーの行を置き、件数が出たときに表を下へ動かさない
            query.isPending && <Skeleton className="h-4 w-12" />
          )
        }
        actions={createAction}
      />
      {liveStatus}
      {openId !== null && (
        <TestItemPanel
          domainId={domainId}
          testItemId={openId}
          readOnly={readOnly}
          onClose={panel.close}
          // 開いた項目が一覧から外れていれば、先頭の行のリンクへ戻す
          returnFocusTo={() =>
            findPanelLink(TEST_PANEL_PARAM, openId) ??
            document.querySelector<HTMLElement>(
              `table[aria-label="${TABLE_LABEL}"] [data-panel-link]`,
            )
          }
          siblings={panelSiblings(query.data?.items, openId, panel.open)}
        />
      )}
    </>
  );
};

type BulkField = keyof TestItemFields;

interface BulkEditBarProps {
  domainId: number;
  /** 送信中に選択を解除して選び直しても押せないままにするよう、表の mutation を使う */
  mutation: ReturnType<typeof useBulkUpdateTestItemsMutation>;
  selectedItems: TestItemListItem[];
  total: number | undefined;
  loading: boolean;
  users: { id: number; label: string }[];
  onClear: () => void;
  /** 変更が終わったとき。押した描画のものを呼ぶ */
  onApplied: () => void;
}

const BULK_FIELD_LABELS: Record<BulkField, string> = {
  progress: "進捗",
  result: "結果",
  assigneeUserId: "担当者",
};

/**
 * 選んだ行の進捗・結果・担当を、メニューから選んだ時点でまとめて変える。
 * 変えた後は、変更前の値へ戻す操作をトーストに添える
 */
const BulkEditBar: React.FC<BulkEditBarProps> = ({
  domainId,
  mutation,
  selectedItems,
  total,
  loading,
  users,
  onClear,
  onApplied,
}) => {
  const undo = useUndoBulkUpdateMutation(domainId);
  const disabledReason = bulkActionDisabledReason(selectedItems.length, mutation.isPending);

  const apply = async <K extends BulkField>(field: K, value: TestItemFields[K], label: string) => {
    // 元に戻すときに使う、変更前の値
    const before = selectedItems;
    const testItemIds = before.map((item) => item.id);
    const showResult = testItemBulkToast.begin();
    let updatedIds: number[];
    try {
      ({ updatedIds } = await mutation.mutateAsync({ testItemIds, [field]: value }));
    } catch {
      // 通知と記録は MutationCache が行う。選択は残してやり直せるようにする
      return;
    }
    onApplied();
    // 選んだ後に削除された項目などは変わらないので、選んだ件数と違えば両方を示す
    const change = `の${BULK_FIELD_LABELS[field]}を「${label}」にしました`;
    const requests = bulkUndoRequests(field, before, updatedIds);
    showResult(
      updatedIds.length === testItemIds.length
        ? `${updatedIds.length}件${change}`
        : `${testItemIds.length}件中${updatedIds.length}件${change}。残りは削除されたため変更していません`,
      {
        undo: requests.length > 0 ? () => undo.mutate(requests) : undefined,
        changed: { field, ids: updatedIds },
      },
    );
  };

  const menu = <K extends BulkField>(
    field: K,
    options: readonly { value: string; label: string; icon?: LucideIcon }[],
    toValue: (value: string) => TestItemFields[K],
  ) => (
    <Menu>
      <MenuTrigger asChild>
        <Button size="sm" variant="secondary" disabledReason={disabledReason}>
          {BULK_FIELD_LABELS[field]}を変更
          <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
        </Button>
      </MenuTrigger>
      <MenuContent align="start">
        {options.map((option) => (
          <MenuItem
            key={option.value}
            icon={option.icon}
            onSelect={() => void apply(field, toValue(option.value), option.label)}
          >
            {option.label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );

  return (
    <BulkActionBar
      label="選択した行の一括変更"
      selectedCount={selectedItems.length}
      total={total}
      loading={loading}
      onClear={onClear}
    >
      {menu("progress", PROGRESS_OPTIONS, (value) => value as TestProgress)}
      {menu("result", RESULT_OPTIONS, (value) => value as TestResult)}
      {menu("assigneeUserId", assigneeOptions(users), assigneeIdOf)}
    </BulkActionBar>
  );
};
