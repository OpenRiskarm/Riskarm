import {
  GLOBAL_SCOPE,
  httpMethodValues,
  PERSPECTIVE_TARGET_LABELS,
  type PerspectiveListItem,
  PerspectiveTarget,
  perspectiveSortKeys,
  perspectiveTargetValues,
} from "@riskarm/shared";
import type React from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { ButtonLink } from "../../../shared/components/button";
import {
  attributesColumnMeta,
  createDataColumnHelper,
  DataTable,
  idCandidates,
  rowActionsColumnMeta,
  shortColumnClass,
  toFilterOptions,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { useLiveStatus } from "../../../shared/components/live-status";
import { PageHeader } from "../../../shared/components/page-header";
import { DetailTitleLink } from "../../../shared/components/panel-link";
import { type RowAction, RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { panelSiblings } from "../../../shared/components/side-panel";
import { fillColumnClass } from "../../../shared/components/styles";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { useListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { usePerspectiveCategoriesQuery } from "../../../shared/hooks/use-perspective-categories";
import { AttributeBadges } from "../../attributes/components/attribute-fields";
import { useAttributeFilterOptions } from "../../attributes/use-attributes";
import { useAuth } from "../../auth/auth-context";
import { useDomainOptionsQuery } from "../../domains/use-domains";
import {
  PERSPECTIVE_PANEL_PARAM,
  PerspectivePreviewPanel,
  usePerspectivePanel,
} from "../components/perspective-preview-panel";
import { PerspectiveScope } from "../components/perspective-scope";
import { PerspectiveTransferActions } from "../components/perspective-transfer-actions";
import { formatMethods } from "../format";
import {
  useBulkDeletePerspectivesMutation,
  useBulkRestorePerspectivesMutation,
  useDeletePerspectiveMutation,
  usePerspectivesQuery,
} from "../use-perspectives";

const helper = createDataColumnHelper<PerspectiveListItem>();
const FILTER_KEYS = [
  "title",
  "category",
  "target",
  "method",
  "attributeId",
  "domain",
  "domainId",
] as const;
const METHOD_OPTIONS = toFilterOptions(httpMethodValues);
const TARGET_OPTIONS = perspectiveTargetValues.map((value) => ({
  value,
  label: PERSPECTIVE_TARGET_LABELS[value],
}));
const numeric = { className: "w-px text-right tabular-nums" };

/** 列定義。タイトルを押すと詳細ページへ移り、行の余白を押すと一覧の横に診断観点のパネルが開く */
const dataColumns = helper.columns([
  helper.accessor("sortOrder", { id: "sortOrder", header: "表示順", meta: numeric }),
  helper.accessor("title", {
    id: "title",
    header: "タイトル",
    meta: wideTextColumnMeta,
    cell: ({ row: { original: p } }) => (
      <DetailTitleLink to={`/perspectives/${p.id}`} param={PERSPECTIVE_PANEL_PARAM} id={p.id}>
        {p.title}
      </DetailTitleLink>
    ),
  }),
  helper.accessor((p) => p.domain?.name ?? "", {
    id: "domain",
    header: "スコープ",
    enableSorting: false,
    meta: { className: "w-48", truncate: true },
    cell: ({ row: { original: p } }) => <PerspectiveScope domain={p.domain} />,
  }),
  helper.accessor("category", {
    id: "category",
    header: "分類",
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => getValue() || "-",
  }),
  helper.accessor("target", {
    id: "target",
    header: "対象",
    enableSorting: false,
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => PERSPECTIVE_TARGET_LABELS[getValue()],
  }),
  helper.accessor("appliesToMethods", {
    id: "appliesToMethods",
    header: "対象メソッド",
    enableSorting: false,
    meta: { className: shortColumnClass },
    cell: ({ getValue, row: { original: p } }) =>
      p.target === PerspectiveTarget.ENDPOINT ? formatMethods(getValue()) : "-",
  }),
  helper.accessor("attributeIds", {
    id: "attributeIds",
    header: "属性",
    enableSorting: false,
    meta: attributesColumnMeta,
    cell: ({ getValue }) => <AttributeBadges ids={getValue()} />,
  }),
  helper.accessor("updatedAt", {
    id: "updatedAt",
    header: "更新日時",
    meta: { className: shortColumnClass },
    sortDescFirst: true,
    cell: ({ getValue }) => <DateTimeText value={getValue()} />,
  }),
]);

const PerspectiveRowActions: React.FC<{ perspective: PerspectiveListItem }> = ({ perspective }) => {
  const { user } = useAuth();
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeletePerspectiveMutation();

  const items: RowAction[] = [
    { label: "詳細", icon: ActionIcons.detail, to: `/perspectives/${perspective.id}` },
    {
      label: "編集",
      icon: ActionIcons.edit,
      to: `/perspectives/${perspective.id}/edit`,
    },
  ];
  if (user?.isAdmin) {
    // 論理削除で削除済みアイテムから復元できるので、名前の入力までは求めない
    items.push(
      deleteAction({
        title: `診断観点「${perspective.title}」を削除してもよろしいですか？`,
        pending: deleteMutation.isPending,
        onConfirm: () => deleteMutation.mutate(perspective.id),
      }),
    );
  }
  return <RowActionsMenu items={items} label={`診断観点 ${perspective.title} の操作`} />;
};

const columns = [
  ...dataColumns,
  helper.display({
    id: "actions",
    header: "操作",
    enableSorting: false,
    meta: rowActionsColumnMeta,
    cell: ({ row }) => <PerspectiveRowActions perspective={row.original} />,
  }),
];

const NO_PERSPECTIVES: PerspectiveListItem[] = [];

export const PerspectiveListPage: React.FC = () => {
  const isAdmin = useAuth().user?.isAdmin ?? false;
  const list = useListParams(perspectiveSortKeys, { sort: "sortOrder", order: "asc" }, FILTER_KEYS);
  const { data: categories } = usePerspectiveCategoriesQuery();
  const query = usePerspectivesQuery(list.params);
  const categoryOptions = toFilterOptions(categories ?? []);
  const attributeFilter = useAttributeFilterOptions();
  const domainCandidates = idCandidates("ドメイン", useDomainOptionsQuery());

  const panel = usePerspectivePanel();
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify(list.params),
    items: query.data?.items ?? NO_PERSPECTIVES,
    getId: (p) => p.id,
    panelOpen: panel.id !== null,
    announce,
  });
  const bulkDelete = useBulkDeletePerspectivesMutation();
  const undoDelete = useBulkRestorePerspectivesMutation("undo");

  return (
    <div className={fillColumnClass}>
      <PageHeader title="診断観点" />
      <DataTable
        label="診断観点一覧"
        actions={
          <>
            <PerspectiveTransferActions />
            <ButtonLink
              to="/perspectives/add"
              variant="primary"
              icon={ActionIcons.create}
              size="sm"
            >
              診断観点を作成
            </ButtonLink>
          </>
        }
        columns={columns}
        query={query}
        list={list}
        getRowId={(p) => String(p.id)}
        onRowActivate={(p) => panel.open(p.id)}
        currentRowId={panel.id}
        emptyMessage="診断観点はまだありません。"
        errorTitle="診断観点の取得に失敗しました"
        getRowLabel={(p) => p.title}
        rowSelection={isAdmin ? selection.rowSelection : undefined}
        onRowSelectionChange={selection.setRowSelection}
        toolbarStart={
          isAdmin && (
            <BulkDeleteBar
              noun="診断観点"
              selected={selection.selectedItems.map((p) => ({ id: p.id, name: p.title }))}
              total={query.data?.total}
              loading={query.isPending}
              pending={bulkDelete.isPending}
              remove={bulkDelete.mutateAsync}
              restore={undoDelete.mutate}
              onClear={selection.clearSelection}
              onApplied={selection.clearSelectionIfUnchanged}
            />
          )
        }
        columnFilters={{
          // ドメインを指定すると、そのドメインで使える診断観点（グローバルを含む）になる
          domain: {
            kind: "combobox",
            label: "スコープ",
            ...domainCandidates,
            options: [{ value: GLOBAL_SCOPE, label: "グローバル" }, ...domainCandidates.options],
            ...list.comboboxFilter("domain", "domainId"),
          },
          title: { kind: "text", label: "タイトル", ...list.filter("title") },
          category: {
            kind: "select",
            label: "分類",
            options: categoryOptions,
            ...list.filter("category"),
          },
          target: {
            kind: "select",
            label: "対象",
            options: TARGET_OPTIONS,
            ...list.filter("target"),
          },
          appliesToMethods: {
            kind: "select",
            label: "対象メソッド",
            options: METHOD_OPTIONS,
            ...list.filter("method"),
          },
          attributeIds: {
            kind: "select",
            label: "属性",
            ...attributeFilter,
            ...list.filter("attributeId"),
          },
        }}
      />
      {liveStatus}
      {panel.id !== null && (
        <PerspectivePreviewPanel
          perspectiveId={panel.id}
          onClose={panel.close}
          siblings={panelSiblings(query.data?.items, panel.id, panel.open)}
        />
      )}
    </div>
  );
};
