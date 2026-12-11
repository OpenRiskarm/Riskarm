import {
  domainSortKeys,
  type FindingListItem,
  findingSortKeys,
  type PerspectiveListItem,
  perspectiveSortKeys,
  type TemplateListItem,
  templateDisplayTitle,
  templateSortKeys,
} from "@riskarm/shared";
import type React from "react";
import { useMemo } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import {
  BulkActionBar,
  bulkActionDisabledReason,
} from "../../../shared/components/bulk-action-bar";
import { Button } from "../../../shared/components/button";
import { useConfirm } from "../../../shared/components/confirm-dialog";
import {
  type ColumnFilter,
  createDataColumnHelper,
  type DataColumn,
  DataTable,
  idCandidates,
  type ListQueryResult,
  rowActionsColumnMeta,
  shortColumnClass,
  toFilterOptions,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { DomainLink } from "../../../shared/components/domain-link";
import { useLiveStatus } from "../../../shared/components/live-status";
import { PageHeader } from "../../../shared/components/page-header";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { fillColumnClass, linkClass } from "../../../shared/components/styles";
import { domainPaths } from "../../../shared/domain-outlet";
import { bulkConfirmText } from "../../../shared/hooks/use-bulk-delete-action";
import {
  type ListParams,
  type ListState,
  useListParams,
} from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { usePerspectiveCategoriesQuery } from "../../../shared/hooks/use-perspective-categories";
import type { DomainListItem } from "../../domains/api";
import {
  useBulkRestoreDomainsMutation,
  useDomainOptionsQuery,
  useDomainsQuery,
  useRestoreDomainMutation,
} from "../../domains/use-domains";
import {
  useBulkRestoreFindingsMutation,
  useFindingsQuery,
  useRestoreFindingMutation,
} from "../../findings/use-findings";
import {
  useBulkRestorePerspectivesMutation,
  usePerspectivesQuery,
  useRestorePerspectiveMutation,
} from "../../perspectives/use-perspectives";
import {
  useBulkRestoreTemplatesMutation,
  useRestoreTemplateMutation,
  useTemplateCategoriesQuery,
  useTemplatesQuery,
} from "../../templates/use-templates";

interface RestoreMutation {
  mutate: (id: number) => void;
  isPending: boolean;
  variables?: number;
}

interface RestoreTarget {
  id: number;
  name: string;
  kind: string;
}

/** 確認してから復元する、行末のメニュー。どの種別でも同じ並びにする */
const RestoreActions: React.FC<{ target: RestoreTarget; mutation: RestoreMutation }> = ({
  target,
  mutation,
}) => {
  const confirm = useConfirm();
  const isPendingThis = mutation.isPending && mutation.variables === target.id;

  const handleRestore = async () => {
    const confirmed = await confirm({
      title: `${target.kind}「${target.name}」を復元してもよろしいですか？`,
      confirmLabel: "復元",
      icon: ActionIcons.restore,
    });
    if (confirmed) mutation.mutate(target.id);
  };

  return (
    <RowActionsMenu
      label={`${target.kind} ${target.name} の操作`}
      items={[
        {
          label: "復元",
          icon: ActionIcons.restore,
          onSelect: handleRestore,
          disabled: mutation.isPending && !isPendingThis,
          pending: isPendingThis,
        },
      ]}
    />
  );
};

interface DeletedRow {
  id: number;
  deletedAt: string | null;
}

interface DeletedKind<T extends DeletedRow, K extends string> {
  /** タブと表の文言に使う名前 */
  label: string;
  /** 行末のメニューの名前と確認の文に使う呼び方 */
  kind: string;
  /** deletedAt を含むこと */
  sortKeys: readonly K[];
  useDeletedList: (params: ListParams<K>) => ListQueryResult<T>;
  useRestore: () => RestoreMutation;
  /** 選んだ行をまとめて復元する（通知の文は bulkRestoreMeta の restore） */
  useBulkRestore: () => {
    mutate: (ids: number[], options: { onSuccess: () => void }) => void;
    isPending: boolean;
  };
  /** 名前の列（列 id はソートキー） */
  name: { id: K; header: string; get: (row: T) => string };
  extraColumns?: DataColumn<T>[];
  /** 検索の条件に使うサーバーのクエリ名。描画をまたいで同じ配列にする */
  filterKeys: readonly string[];
  /** 列 id ごとの検索欄。種別ごとにパネルを作り直すので、hook を呼んでよい */
  useColumnFilters: (list: ListState<K>) => Partial<Record<string, ColumnFilter>>;
  detailPath: (id: number) => string;
}

// 同じ名前の項目を見分けられるよう ID も出す
const idMeta = { className: "w-px text-right tabular-nums" };

const NO_ROWS: never[] = [];

function DeletedPanel<T extends DeletedRow, K extends string>({
  config,
}: {
  // ソートキーに deletedAt が無い設定は型エラーにする
  config: DeletedKind<T, K> & ("deletedAt" extends K ? unknown : never);
}): React.ReactElement {
  const list = useListParams(
    config.sortKeys,
    { sort: "deletedAt" as K, order: "desc" },
    config.filterKeys,
  );
  const columnFilters = config.useColumnFilters(list);
  const query = config.useDeletedList(list.params);
  // useMutation の戻り値は描画ごとに別のオブジェクトなので、列の作り直しは使う値の変化に限る
  const { mutate, isPending, variables } = config.useRestore();
  const bulkRestore = config.useBulkRestore();
  const confirm = useConfirm();
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection<T>({
    key: JSON.stringify(list.params),
    items: query.data?.items ?? NO_ROWS,
    getId: (row) => row.id,
    panelOpen: false,
    announce,
  });
  const selectedIds = selection.selectedItems.map((row) => row.id);
  const restoreSelected = async () => {
    const { title, names } = bulkConfirmText(
      config.kind,
      "復元",
      selection.selectedItems.map((row) => ({ id: row.id, name: config.name.get(row) })),
    );
    const confirmed = await confirm({
      title,
      body: names,
      confirmLabel: "復元",
      icon: ActionIcons.restore,
    });
    if (confirmed) {
      bulkRestore.mutate(selectedIds, { onSuccess: selection.clearSelectionIfUnchanged });
    }
  };

  const columns = useMemo(() => {
    const helper = createDataColumnHelper<T>();
    const { name } = config;
    return helper.columns([
      helper.accessor((row) => row.id, {
        id: "id",
        header: "ID",
        enableSorting: config.sortKeys.includes("id" as K),
        meta: idMeta,
      }),
      helper.accessor((row) => name.get(row), {
        id: name.id,
        header: name.header,
        meta: wideTextColumnMeta,
        cell: ({ row: { original } }) => (
          <Link to={config.detailPath(original.id)} className={linkClass}>
            {name.get(original)}
          </Link>
        ),
      }),
      ...(config.extraColumns ?? []),
      helper.accessor((row) => row.deletedAt, {
        id: "deletedAt",
        header: "削除日時",
        sortDescFirst: true,
        meta: { className: shortColumnClass },
        cell: ({ getValue }) => <DateTimeText value={getValue()} />,
      }),
      helper.display({
        id: "actions",
        header: "操作",
        enableSorting: false,
        meta: rowActionsColumnMeta,
        cell: ({ row: { original } }) => (
          <RestoreActions
            target={{ id: original.id, name: name.get(original), kind: config.kind }}
            mutation={{ mutate, isPending, variables }}
          />
        ),
      }),
    ]);
  }, [config, mutate, isPending, variables]);

  return (
    <>
      <DataTable
        label={`削除済み${config.label}`}
        columns={columns}
        query={query}
        list={list}
        getRowId={(row) => String(row.id)}
        emptyMessage={`削除された${config.label}はありません。`}
        errorTitle={`削除済み${config.label}の取得に失敗しました`}
        columnFilters={columnFilters}
        getRowLabel={config.name.get}
        rowSelection={selection.rowSelection}
        onRowSelectionChange={selection.setRowSelection}
        toolbarStart={
          <BulkActionBar
            label={`選択した${config.label}の一括操作`}
            selectedCount={selectedIds.length}
            total={query.data?.total}
            loading={query.isPending}
            onClear={selection.clearSelection}
          >
            <Button
              size="sm"
              variant="secondary"
              icon={ActionIcons.restore}
              disabledReason={bulkActionDisabledReason(selectedIds.length, bulkRestore.isPending)}
              onClick={() => void restoreSelected()}
            >
              復元
            </Button>
          </BulkActionBar>
        }
      />
      {liveStatus}
    </>
  );
}

const DOMAINS: DeletedKind<DomainListItem, (typeof domainSortKeys)[number]> = {
  label: "ドメイン",
  kind: "ドメイン",
  sortKeys: domainSortKeys,
  useDeletedList: (params) => useDomainsQuery(params, "only"),
  useRestore: useRestoreDomainMutation,
  useBulkRestore: () => useBulkRestoreDomainsMutation("restore"),
  name: { id: "name", header: "名前", get: (d) => d.name },
  filterKeys: ["name"],
  useColumnFilters: (list) => ({ name: { kind: "text", label: "名前", ...list.filter("name") } }),
  detailPath: domainPaths.overview,
};

const FINDINGS: DeletedKind<FindingListItem, (typeof findingSortKeys)[number]> = {
  label: "Finding",
  kind: "Finding",
  sortKeys: findingSortKeys,
  useDeletedList: (params) => useFindingsQuery(params, { deleted: "only" }),
  useRestore: useRestoreFindingMutation,
  useBulkRestore: () => useBulkRestoreFindingsMutation("restore"),
  name: { id: "title", header: "タイトル", get: (f) => f.title },
  extraColumns: [
    createDataColumnHelper<FindingListItem>().accessor((f) => f.domain.name, {
      id: "domain",
      header: "ドメイン",
      meta: { className: "w-48", truncate: true },
      cell: ({ row: { original } }) => <DomainLink domain={original.domain} />,
    }),
  ],
  // 削除済みのドメインは候補に無いので、ドメイン名の文字でも検索できる
  filterKeys: ["title", "domain", "domainId"],
  useColumnFilters: function useFindingFilters(list) {
    const domainOptions = useDomainOptionsQuery();
    return {
      title: { kind: "text", label: "タイトル", ...list.filter("title") },
      domain: {
        kind: "combobox",
        label: "ドメイン",
        ...idCandidates("ドメイン", domainOptions),
        ...list.comboboxFilter("domain", "domainId"),
      },
    };
  },
  detailPath: (id) => `/findings/${id}`,
};

const PERSPECTIVES: DeletedKind<PerspectiveListItem, (typeof perspectiveSortKeys)[number]> = {
  label: "診断観点",
  kind: "診断観点",
  sortKeys: perspectiveSortKeys,
  useDeletedList: (params) => usePerspectivesQuery(params, { deleted: "only" }),
  useRestore: useRestorePerspectiveMutation,
  useBulkRestore: () => useBulkRestorePerspectivesMutation("restore"),
  name: { id: "title", header: "タイトル", get: (p) => p.title },
  extraColumns: [
    createDataColumnHelper<PerspectiveListItem>().accessor("category", {
      id: "category",
      header: "分類",
      meta: { className: shortColumnClass },
      cell: ({ getValue }) => getValue() || "-",
    }),
  ],
  filterKeys: ["title", "category"],
  useColumnFilters: function usePerspectiveFilters(list) {
    const { data: categories } = usePerspectiveCategoriesQuery("only");
    return {
      title: { kind: "text", label: "タイトル", ...list.filter("title") },
      category: {
        kind: "select",
        label: "分類",
        options: toFilterOptions(categories ?? []),
        ...list.filter("category"),
      },
    };
  },
  detailPath: (id) => `/perspectives/${id}`,
};

const TEMPLATES: DeletedKind<TemplateListItem, (typeof templateSortKeys)[number]> = {
  label: "テンプレート",
  kind: "テンプレート",
  sortKeys: templateSortKeys,
  useDeletedList: (params) => useTemplatesQuery(params, "only"),
  useRestore: useRestoreTemplateMutation,
  useBulkRestore: () => useBulkRestoreTemplatesMutation("restore"),
  name: { id: "title", header: "タイトル", get: templateDisplayTitle },
  extraColumns: [
    createDataColumnHelper<TemplateListItem>().accessor("category", {
      id: "category",
      header: "分類",
      meta: { className: shortColumnClass },
      enableSorting: false,
      cell: ({ getValue }) => getValue() || "-",
    }),
  ],
  filterKeys: ["title", "category"],
  useColumnFilters: function useTemplateFilters(list) {
    const { data: categories } = useTemplateCategoriesQuery("only");
    return {
      title: { kind: "text", label: "タイトル", ...list.filter("title") },
      category: {
        kind: "select",
        label: "分類",
        options: toFilterOptions(categories ?? []),
        ...list.filter("category"),
      },
    };
  },
  detailPath: (id) => `/templates/${id}`,
};

// 種別ごとに使う hook が違うので、タブを切り替えたら作り直す（key に種別を渡す）
const PANELS = {
  domains: { label: DOMAINS.label, render: () => <DeletedPanel key="domains" config={DOMAINS} /> },
  findings: {
    label: FINDINGS.label,
    render: () => <DeletedPanel key="findings" config={FINDINGS} />,
  },
  perspectives: {
    label: PERSPECTIVES.label,
    render: () => <DeletedPanel key="perspectives" config={PERSPECTIVES} />,
  },
  templates: {
    label: TEMPLATES.label,
    render: () => <DeletedPanel key="templates" config={TEMPLATES} />,
  },
};

const TABS = Object.entries(PANELS).map(([type, { label }]) => ({
  to: `/admin/deleted-items/${type}`,
  label,
}));

/** 種別ごとのタブで、削除済みの項目をページ分割して一覧する（管理者のみ） */
export const DeletedItemsPage: React.FC = () => {
  const { type = "" } = useParams<{ type: string }>();
  if (!Object.hasOwn(PANELS, type)) {
    return <Navigate to="/admin/deleted-items/domains" replace />;
  }

  return (
    <div className={fillColumnClass}>
      <PageHeader
        title="削除済みアイテム"
        tabs={{ label: "削除済みアイテムの種別", items: TABS }}
      />
      {PANELS[type as keyof typeof PANELS].render()}
    </div>
  );
};
