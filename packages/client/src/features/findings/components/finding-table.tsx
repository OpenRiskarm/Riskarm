import {
  FINDING_STATUS_LABELS,
  type FindingListItem,
  type FindingSortKey,
  findingSortKeys,
  findingStatusValues,
} from "@riskarm/shared";
import type React from "react";
import { useCallback, useMemo } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import {
  type ColumnFilter,
  centerColumnMeta,
  createDataColumnHelper,
  DataTable,
  type FilterOption,
  idCandidates,
  type ListQueryResult,
  rowActionsColumnMeta,
  shortColumnClass,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { DomainLink } from "../../../shared/components/domain-link";
import { FindingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import { canEditFinding } from "../../../shared/components/finding-content/finding-overview";
import {
  riskColumnFilters,
  riskColumns,
} from "../../../shared/components/finding-content/risk-columns";
import { StatusBadge } from "../../../shared/components/finding-content/status-badge";
import { useLiveStatus } from "../../../shared/components/live-status";
import { OneLineList } from "../../../shared/components/one-line-list";
import { DetailTitleLink } from "../../../shared/components/panel-link";
import { type RowAction, RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { panelSiblings } from "../../../shared/components/side-panel";
import { type ListState, useListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { useAuth } from "../../auth/auth-context";
import { useDomainOptionsQuery } from "../../domains/use-domains";
import { useUserOptionsQuery } from "../../users/use-users";
import { useDeleteFindingAction } from "../use-delete-finding-action";
import { FindingBulkBar } from "./finding-bulk-bar";
import { FINDING_PANEL_PARAM, FindingPreviewPanel, useFindingPanel } from "./finding-preview-panel";

/**
 * 表の列で検索できる条件。キーはサーバーのクエリ名（location はドメイン別の一覧だけが受け付ける）。
 * ドメイン・担当者・レビュアーは、文字の部分一致と、候補から選んだ id の2つのキーを持つ
 */
const FILTER_KEYS = [
  "domain",
  "domainId",
  "title",
  "location",
  "riskLevel",
  "severity",
  "feasibility",
  "assignee",
  "assigneeId",
  "reviewer",
  "reviewerId",
  "status",
] as const;
type FindingFilterKey = (typeof FILTER_KEYS)[number];
export type FindingListState = ListState<FindingSortKey, FindingFilterKey>;

const NO_HIDDEN_COLUMNS: readonly OptionalColumn[] = [];
const FILTER_KEYS_OF_COLUMN: Record<OptionalColumn | "locations", readonly FindingFilterKey[]> = {
  domain: ["domain", "domainId"],
  locations: ["location"],
  assignee: ["assignee", "assigneeId"],
  reviewer: ["reviewer", "reviewerId"],
  status: ["status"],
};

/**
 * Finding 一覧の URL 状態。既定は新しい順。
 * 隠す列（FindingTable の hide・withLocations と同じ値。描画をまたいで同じ配列を渡す）の検索の条件は、
 * URL に残っていても送らない
 */
export function useFindingListParams(
  hide: readonly OptionalColumn[] = NO_HIDDEN_COLUMNS,
  withLocations = false,
): FindingListState {
  const filterKeys = useMemo(() => {
    const hidden = hiddenColumns(hide, withLocations);
    return FILTER_KEYS.filter(
      (key) => !hidden.some((column) => FILTER_KEYS_OF_COLUMN[column].includes(key)),
    );
  }, [hide, withLocations]);
  return useListParams(findingSortKeys, { sort: "id", order: "desc" }, filterKeys);
}

const STATUS_OPTIONS = findingStatusValues.map((value) => ({
  value,
  label: FINDING_STATUS_LABELS[value],
}));

type OptionalColumn = "domain" | "assignee" | "reviewer" | "status";

/** 表示しない列。発生箇所はドメイン別の一覧だけが返すので、withLocations でなければ隠す */
function hiddenColumns(
  hide: readonly OptionalColumn[],
  withLocations: boolean,
): readonly (OptionalColumn | "locations")[] {
  return withLocations ? hide : [...hide, "locations"];
}

const helper = createDataColumnHelper<FindingListItem>();

const notSet = <span className="text-text-secondary">未割当</span>;

/** 列定義。タイトルを押すと詳細ページへ移り、行の余白を押すと一覧の横に Finding のパネルが開く */
const allColumns = helper.columns([
  helper.accessor((f) => f.domain.name, {
    id: "domain",
    header: "ドメイン",
    meta: { className: "w-48", truncate: true },
    cell: ({ row: { original: f } }) => <DomainLink domain={f.domain} />,
  }),
  helper.accessor("title", {
    id: "title",
    header: "タイトル",
    meta: wideTextColumnMeta,
    cell: ({ row: { original: f } }) => (
      <DetailTitleLink to={`/findings/${f.id}`} param={FINDING_PANEL_PARAM} id={f.id}>
        <FindingDisplayTitle finding={f} />
      </DetailTitleLink>
    ),
  }),
  helper.display({
    id: "locations",
    header: "発生箇所",
    enableSorting: false,
    meta: { className: "w-64", truncate: true },
    cell: ({ row: { original: f } }) =>
      f.locations && f.locations.length > 0 ? (
        <OneLineList
          items={f.locations.map(({ method, path }) => `${method} ${path}`)}
          className="font-mono text-xs"
        />
      ) : (
        "-"
      ),
  }),
  ...riskColumns<FindingListItem>(),
  helper.accessor((f) => f.assignedUser?.username, {
    id: "assignee",
    header: "担当者",
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => getValue() ?? notSet,
  }),
  helper.accessor((f) => f.reviewerUser?.username, {
    id: "reviewer",
    header: "レビュアー",
    meta: { className: shortColumnClass, hideWithPanel: true },
    cell: ({ getValue }) => getValue() ?? notSet,
  }),
  helper.accessor("status", {
    id: "status",
    header: "進捗",
    meta: centerColumnMeta,
    cell: ({ getValue }) => <StatusBadge status={getValue()} />,
  }),
  helper.display({
    id: "actions",
    header: "操作",
    enableSorting: false,
    meta: rowActionsColumnMeta,
    cell: ({ row: { original: f } }) => <FindingRowActions finding={f} />,
  }),
]);

const FindingRowActions: React.FC<{ finding: FindingListItem }> = ({ finding }) => {
  const { user } = useAuth();
  const deleteAction = useDeleteFindingAction(finding);
  const items: RowAction[] = [
    { label: "詳細", icon: ActionIcons.detail, to: `/findings/${finding.id}` },
  ];
  if (canEditFinding(finding, user)) {
    items.push({ label: "編集", icon: ActionIcons.edit, to: `/findings/${finding.id}/edit` });
  }
  if (deleteAction) items.push(deleteAction);
  return <RowActionsMenu items={items} label={`Finding ${finding.title} の操作`} />;
};

interface FindingTableProps {
  query: ListQueryResult<FindingListItem>;
  list: FindingListState;
  /** 画面の文脈で決まっていて表示しても意味の無い列（ドメイン詳細のドメインなど） */
  hide?: readonly OptionalColumn[];
  /** 発生箇所の列を出す。ドメイン別の一覧だけが発生箇所を返す */
  withLocations?: boolean;
  emptyMessage?: string;
  /** 右下の帯に置く操作（作成ボタンなど） */
  actions?: React.ReactNode;
  /** 行を選ばせず、一括操作を出さない（削除済みのドメインなど） */
  readOnly?: boolean;
}

const NO_FINDINGS: FindingListItem[] = [];
const findingRowLabel = (f: FindingListItem) => f.title;

/** Finding の一覧表。全体一覧・ドメイン詳細・ユーザーの担当とレビューで共通 */
export const FindingTable: React.FC<FindingTableProps> = ({
  query,
  list,
  hide = [],
  withLocations = false,
  emptyMessage = "Findingはまだありません。",
  actions,
  readOnly = false,
}) => {
  const panel = useFindingPanel();
  const { user } = useAuth();
  const { announce, region: liveStatus } = useLiveStatus();
  // 呼び出し側が配列リテラルを渡しても、列が変わらない限り同じ列定義を使う
  const hiddenKey = hiddenColumns(hide, withLocations).join(",");
  const columns = useMemo(() => {
    const hidden = hiddenKey.split(",");
    return allColumns.filter((column) => !hidden.includes(column.id ?? ""));
  }, [hiddenKey]);
  const domainOptions = useDomainOptionsQuery({ enabled: !hide.includes("domain") });
  const userOptions = useUserOptionsQuery();
  const candidates: Candidates = {
    domains: idCandidates("ドメイン", domainOptions),
    users: idCandidates("ユーザー", userOptions),
  };
  const isAdmin = user?.isAdmin ?? false;
  const selectBlockedReason = useCallback(
    (f: FindingListItem) => {
      if (f.domain.deleted) return "削除されたドメインのFindingは変更できません";
      if (!isAdmin && f.assignedUserId !== user?.id) return "担当しているFindingだけを選べます";
      return undefined;
    },
    [isAdmin, user?.id],
  );
  const {
    rowSelection,
    setRowSelection,
    selectedItems,
    clearSelection,
    clearSelectionIfUnchanged,
  } = useListSelection({
    key: JSON.stringify(list.params),
    items: query.data?.items ?? NO_FINDINGS,
    getId: (f) => f.id,
    getSelectBlockedReason: selectBlockedReason,
    panelOpen: panel.id !== null,
    announce,
  });
  return (
    <>
      <DataTable
        label="Finding一覧"
        columns={columns}
        query={query}
        list={list}
        getRowId={(f) => String(f.id)}
        emptyMessage={emptyMessage}
        errorTitle="Findingの取得に失敗しました"
        columnFilters={columnFilters(list, candidates)}
        onRowActivate={(f) => panel.open(f.id)}
        currentRowId={panel.id}
        actions={actions}
        getRowLabel={findingRowLabel}
        rowSelection={readOnly ? undefined : rowSelection}
        onRowSelectionChange={setRowSelection}
        getRowSelectBlockedReason={selectBlockedReason}
        toolbarStart={
          !readOnly && (
            <FindingBulkBar
              selectedItems={selectedItems}
              total={query.data?.total}
              loading={query.isPending}
              users={userOptions.data ?? []}
              onClear={clearSelection}
              onApplied={clearSelectionIfUnchanged}
            />
          )
        }
      />
      {liveStatus}
      {panel.id !== null && (
        <FindingPreviewPanel
          findingId={panel.id}
          onClose={panel.close}
          siblings={panelSiblings(query.data?.items, panel.id, panel.open)}
        />
      )}
    </>
  );
};

type Candidates = Record<
  "domains" | "users",
  { options: readonly FilterOption[]; missingLabel: string }
>;

/** 列 id ごとの検索欄。表示しない列の検索欄は DataTable が描かない */
function columnFilters(
  list: FindingListState,
  candidates: Candidates,
): Partial<Record<string, ColumnFilter>> {
  return {
    domain: {
      kind: "combobox",
      label: "ドメイン",
      ...candidates.domains,
      ...list.comboboxFilter("domain", "domainId"),
    },
    title: { kind: "text", label: "タイトル", ...list.filter("title") },
    locations: { kind: "text", label: "発生箇所", ...list.filter("location") },
    ...riskColumnFilters(list),
    assignee: {
      kind: "combobox",
      label: "担当者",
      ...candidates.users,
      ...list.comboboxFilter("assignee", "assigneeId"),
    },
    reviewer: {
      kind: "combobox",
      label: "レビュアー",
      ...candidates.users,
      ...list.comboboxFilter("reviewer", "reviewerId"),
    },
    status: {
      kind: "select",
      label: "進捗",
      options: STATUS_OPTIONS,
      ...list.filter("status"),
    },
  };
}
