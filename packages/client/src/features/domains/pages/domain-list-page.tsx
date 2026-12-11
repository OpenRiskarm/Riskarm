import { domainSortKeys } from "@riskarm/shared";
import type React from "react";
import { Link } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { ButtonLink } from "../../../shared/components/button";
import {
  createDataColumnHelper,
  DataTable,
  rowActionsColumnMeta,
  shortColumnClass,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { useLiveStatus } from "../../../shared/components/live-status";
import { PageHeader } from "../../../shared/components/page-header";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { fillColumnClass, linkClass } from "../../../shared/components/styles";
import { domainPaths } from "../../../shared/domain-outlet";
import { useListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { formatDateRange } from "../../../shared/utils/date";
import { useAuth } from "../../auth/auth-context";
import type { DomainListItem } from "../api";
import { useDeleteDomainAction } from "../use-delete-domain-action";
import {
  useBulkDeleteDomainsMutation,
  useBulkRestoreDomainsMutation,
  useDomainsQuery,
} from "../use-domains";

const DomainRowActions: React.FC<{ domain: DomainListItem }> = ({ domain }) => {
  const deleteAction = useDeleteDomainAction(domain);
  return (
    <RowActionsMenu
      label={`ドメイン ${domain.name} の操作`}
      items={[
        { label: "編集", icon: ActionIcons.edit, to: domainPaths.edit(domain.id) },
        ...(deleteAction ? [deleteAction] : []),
      ]}
    />
  );
};

const helper = createDataColumnHelper<DomainListItem>();

const columns = helper.columns([
  helper.accessor("name", {
    id: "name",
    header: "ドメイン名",
    meta: { className: "w-64", truncate: true },
    cell: ({ row: { original: domain } }) => (
      <Link to={domainPaths.overview(domain.id)} className={linkClass}>
        {domain.name}
      </Link>
    ),
  }),
  helper.accessor("description", {
    header: "説明",
    enableSorting: false,
    meta: wideTextColumnMeta,
  }),
  helper.accessor("url", {
    id: "url",
    header: "URL",
    meta: { className: "w-64", truncate: true },
    cell: ({ getValue }) =>
      getValue() && (
        <a href={getValue()} target="_blank" rel="noreferrer" className={linkClass}>
          {getValue()}
        </a>
      ),
  }),
  helper.accessor("startDate", {
    id: "startDate",
    header: "診断期間",
    meta: { className: `${shortColumnClass} text-center tabular-nums` },
    cell: ({ row: { original: domain } }) => formatDateRange(domain.startDate, domain.endDate),
  }),
  helper.display({
    id: "actions",
    header: "操作",
    enableSorting: false,
    meta: rowActionsColumnMeta,
    cell: ({ row: { original: domain } }) => <DomainRowActions domain={domain} />,
  }),
]);

const FILTER_KEYS = ["name", "description", "url"] as const;

const NO_DOMAINS: DomainListItem[] = [];

export const DomainListPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const list = useListParams(domainSortKeys, { sort: "createdAt", order: "desc" }, FILTER_KEYS);
  const query = useDomainsQuery(list.params);
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify(list.params),
    items: query.data?.items ?? NO_DOMAINS,
    getId: (domain) => domain.id,
    panelOpen: false,
    announce,
  });
  const bulkDelete = useBulkDeleteDomainsMutation();
  const undoDelete = useBulkRestoreDomainsMutation("undo");

  return (
    <div className={fillColumnClass}>
      <PageHeader title="ドメイン" />

      <DataTable
        label="ドメイン一覧"
        actions={
          <>
            {isAdmin && (
              <ButtonLink
                to="/domains/bulk-add"
                variant="secondary"
                icon={ActionIcons.import}
                size="sm"
              >
                ドメインをインポート
              </ButtonLink>
            )}
            <ButtonLink to="/domains/add" variant="primary" icon={ActionIcons.create} size="sm">
              ドメインを追加
            </ButtonLink>
          </>
        }
        columns={columns}
        query={query}
        list={list}
        getRowId={(domain) => String(domain.id)}
        emptyMessage="ドメインはまだありません。"
        errorTitle="ドメインの取得に失敗しました"
        getRowLabel={(domain) => domain.name}
        rowSelection={isAdmin ? selection.rowSelection : undefined}
        onRowSelectionChange={selection.setRowSelection}
        toolbarStart={
          isAdmin && (
            <BulkDeleteBar
              noun="ドメイン"
              selected={selection.selectedItems.map(({ id, name }) => ({ id, name }))}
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
          name: { kind: "text", label: "ドメイン名", ...list.filter("name") },
          description: { kind: "text", label: "説明", ...list.filter("description") },
          url: { kind: "text", label: "URL", ...list.filter("url") },
        }}
      />
      {liveStatus}
    </div>
  );
};
