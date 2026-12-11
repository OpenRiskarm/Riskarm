import { type TemplateListItem, templateDisplayTitle, templateSortKeys } from "@riskarm/shared";
import type React from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { ButtonLink } from "../../../shared/components/button";
import {
  attributesColumnMeta,
  createDataColumnHelper,
  DataTable,
  rowActionsColumnMeta,
  shortColumnClass,
  toFilterOptions,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import {
  riskColumnFilters,
  riskColumns,
} from "../../../shared/components/finding-content/risk-columns";
import { useLiveStatus } from "../../../shared/components/live-status";
import { PageHeader } from "../../../shared/components/page-header";
import { DetailTitleLink } from "../../../shared/components/panel-link";
import { type RowAction, RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { panelSiblings } from "../../../shared/components/side-panel";
import { fillColumnClass } from "../../../shared/components/styles";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { useListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { AttributeBadges } from "../../attributes/components/attribute-fields";
import { useAttributeFilterOptions } from "../../attributes/use-attributes";
import { useAuth } from "../../auth/auth-context";
import { PerspectiveTransferActions } from "../../perspectives/components/perspective-transfer-actions";
import {
  TEMPLATE_PANEL_PARAM,
  TemplatePreviewPanel,
  useTemplatePanel,
} from "../components/template-preview-panel";
import {
  useBulkDeleteTemplatesMutation,
  useBulkRestoreTemplatesMutation,
  useDeleteTemplateMutation,
  useTemplateCategoriesQuery,
  useTemplatesQuery,
} from "../use-templates";

const FILTER_KEYS = [
  "title",
  "category",
  "riskLevel",
  "severity",
  "feasibility",
  "attributeId",
] as const;

const helper = createDataColumnHelper<TemplateListItem>();

/** 列定義。タイトルを押すと詳細ページへ移り、行の余白を押すと一覧の横にテンプレートのパネルが開く */
const dataColumns = helper.columns([
  helper.accessor("title", {
    id: "title",
    header: "タイトル",
    meta: wideTextColumnMeta,
    cell: ({ row: { original: template } }) => (
      <DetailTitleLink
        to={`/templates/${template.id}`}
        param={TEMPLATE_PANEL_PARAM}
        id={template.id}
      >
        {templateDisplayTitle(template)}
      </DetailTitleLink>
    ),
  }),
  helper.accessor("category", {
    id: "category",
    header: "分類",
    enableSorting: false,
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => getValue() || "-",
  }),
  ...riskColumns<TemplateListItem>(),
  helper.accessor("attributeIds", {
    id: "attributeIds",
    header: "属性",
    enableSorting: false,
    meta: attributesColumnMeta,
    cell: ({ getValue }) => <AttributeBadges ids={getValue()} />,
  }),
]);

const TemplateRowActions: React.FC<{ template: TemplateListItem }> = ({ template }) => {
  const { user } = useAuth();
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteTemplateMutation();

  const items: RowAction[] = [
    { label: "詳細", icon: ActionIcons.detail, to: `/templates/${template.id}` },
    { label: "編集", icon: ActionIcons.edit, to: `/templates/${template.id}/edit` },
  ];
  if (user?.isAdmin) {
    items.push(
      deleteAction({
        title: `テンプレート「${template.title}」を削除してもよろしいですか？`,
        pending: deleteMutation.isPending,
        onConfirm: () => deleteMutation.mutate(template.id),
      }),
    );
  }
  return <RowActionsMenu items={items} label={`テンプレート ${template.title} の操作`} />;
};

const columns = [
  ...dataColumns,
  helper.display({
    id: "actions",
    header: "操作",
    enableSorting: false,
    meta: rowActionsColumnMeta,
    cell: ({ row }) => <TemplateRowActions template={row.original} />,
  }),
];

const NO_TEMPLATES: TemplateListItem[] = [];

export const TemplateListPage: React.FC = () => {
  const isAdmin = useAuth().user?.isAdmin ?? false;
  const list = useListParams(templateSortKeys, { sort: "title", order: "asc" }, FILTER_KEYS);
  const query = useTemplatesQuery(list.params);
  const panel = useTemplatePanel();
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify(list.params),
    items: query.data?.items ?? NO_TEMPLATES,
    getId: (template) => template.id,
    panelOpen: panel.id !== null,
    announce,
  });
  const bulkDelete = useBulkDeleteTemplatesMutation();
  const undoDelete = useBulkRestoreTemplatesMutation("undo");
  const attributeFilter = useAttributeFilterOptions();
  const { data: categories } = useTemplateCategoriesQuery();
  const categoryOptions = toFilterOptions(categories ?? []);

  return (
    <div className={fillColumnClass}>
      <PageHeader title="テンプレート" />
      <DataTable
        label="テンプレート一覧"
        actions={
          <>
            <PerspectiveTransferActions />
            <ButtonLink to="/templates/add" variant="primary" icon={ActionIcons.create} size="sm">
              テンプレートを作成
            </ButtonLink>
          </>
        }
        columns={columns}
        query={query}
        list={list}
        getRowId={(template) => String(template.id)}
        onRowActivate={(template) => panel.open(template.id)}
        currentRowId={panel.id}
        emptyMessage="テンプレートはまだありません。"
        errorTitle="テンプレートの取得に失敗しました"
        getRowLabel={templateDisplayTitle}
        rowSelection={isAdmin ? selection.rowSelection : undefined}
        onRowSelectionChange={selection.setRowSelection}
        toolbarStart={
          isAdmin && (
            <BulkDeleteBar
              noun="テンプレート"
              selected={selection.selectedItems.map(({ id, title }) => ({ id, name: title }))}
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
          title: { kind: "text", label: "タイトル", ...list.filter("title") },
          category: {
            kind: "select",
            label: "分類",
            options: categoryOptions,
            ...list.filter("category"),
          },
          ...riskColumnFilters(list),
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
        <TemplatePreviewPanel
          templateId={panel.id}
          onClose={panel.close}
          siblings={panelSiblings(query.data?.items, panel.id, panel.open)}
        />
      )}
    </div>
  );
};
