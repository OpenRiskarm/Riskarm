import type { FlowListItem } from "@riskarm/shared";
import { parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { DeletedBadge } from "../../../shared/components/badge";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { Button } from "../../../shared/components/button";
import {
  createDataColumnHelper,
  DataTable,
  rowActionsColumnMeta,
  shortColumnClass,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { useLiveStatus } from "../../../shared/components/live-status";
import { findPanelLink, PanelLink } from "../../../shared/components/panel-link";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { leavePanel, panelSiblings } from "../../../shared/components/side-panel";
import { Switch } from "../../../shared/components/switch";
import { useDomainOutlet } from "../../../shared/domain-outlet";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { localPage, useLocalListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { includesText } from "../../../shared/utils/includes-text";
import { useAuth } from "../../auth/auth-context";
import { FlowPanel } from "../components/flow-panel";
import {
  useBulkDeleteFlowsMutation,
  useBulkRestoreFlowsMutation,
  useDeleteFlowMutation,
  useFlowsQuery,
  useRestoreFlowMutation,
} from "../use-flows";

/** 開いているパネル。"new" は追加、数値は開く遷移フローの id */
const PANEL_PARAM = "flow";
const NEW_PANEL = "new";
/** 削除済みも表示するか（`?deleted=include`、管理者だけ）。値はサーバーの指定と同じにする */
const DELETED_PARAM = parseAsStringLiteral(["include"] as const);
/** 復元した行の背景を変えておく時間 */
const RESTORED_HIGHLIGHT_MS = 600;

function parsePanel(value: string | null): { id: number | null } | null {
  if (value === null) return null;
  if (value === NEW_PANEL) return { id: null };
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? { id } : null;
}

const NO_FLOWS: FlowListItem[] = [];

const isActive = (flow: FlowListItem) => !flow.deleted;

/** 削除済みの行は一括削除の対象にしない（行の「…」から復元する） */
const selectBlockedReason = (flow: FlowListItem) =>
  flow.deleted ? "削除済みの遷移フローは選べません" : undefined;

const RowActions: React.FC<{
  flow: FlowListItem;
  domainId: number;
  /** 復元して一覧を取り直し終えたときに呼ぶ */
  onRestored: (id: number) => void;
}> = ({ flow, domainId, onRestored }) => {
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteFlowMutation(domainId);
  const restoreMutation = useRestoreFlowMutation(domainId);
  return (
    <RowActionsMenu
      label={`遷移フロー ${flow.name} の操作`}
      items={[
        flow.deleted
          ? {
              label: "復元",
              icon: ActionIcons.restore,
              pending: restoreMutation.isPending,
              onSelect: () =>
                restoreMutation.mutate(flow.id, { onSuccess: () => onRestored(flow.id) }),
            }
          : deleteAction({
              title: `遷移フロー「${flow.name}」を削除してもよろしいですか？`,
              pending: deleteMutation.isPending,
              onConfirm: () => deleteMutation.mutate(flow.id),
            }),
      ]}
    />
  );
};

/**
 * 巡回で確認した多段の処理（購入、パスワードの再設定など）の、順序付きのステップの一覧。
 * 管理者は削除済みの遷移フローも合わせて表示して復元できる
 */
export const DomainFlowsTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const readOnly = domain.deleted;
  const isAdmin = useAuth().user?.isAdmin ?? false;
  // 削除済みのドメインでは復元させないので、削除済みを表示させない
  const canShowDeleted = isAdmin && !readOnly;
  const [deletedParam, setDeletedParam] = useQueryState("deleted", DELETED_PARAM);
  const showDeleted = canShowDeleted && deletedParam === "include";
  const query = useFlowsQuery(domain.id, showDeleted ? "include" : undefined);
  const [panelValue, setPanel] = useQueryState(PANEL_PARAM, { history: "push" });
  const panel = parsePanel(panelValue);
  const list = useLocalListParams();
  // 遷移フローはドメインの分をまとめて読むので、検索も画面で行う
  const [name, setName] = useQueryState("name", parseAsString.withDefault(""));
  const [restoredId, setRestoredId] = useState<number | null>(null);
  useEffect(() => {
    if (restoredId === null) return;
    const timer = setTimeout(() => setRestoredId(null), RESTORED_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [restoredId]);

  const flows = query.data ?? NO_FLOWS;
  const page = localPage(
    flows.filter((flow) => includesText(flow.name, name)),
    list.params,
  );
  // 削除済みのドメインでは削除できないので、選択の列も出さない
  const canBulkDelete = isAdmin && !readOnly;
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify([domain.id, list.params, showDeleted, name]),
    items: page.data.items,
    getId: (flow) => flow.id,
    getSelectBlockedReason: selectBlockedReason,
    panelOpen: panel !== null,
    announce,
  });
  const bulkDelete = useBulkDeleteFlowsMutation(domain.id);
  const undoDelete = useBulkRestoreFlowsMutation(domain.id);

  const columns = useMemo(() => {
    const helper = createDataColumnHelper<FlowListItem>();
    return [
      helper.accessor("name", {
        header: "名前",
        enableSorting: false,
        meta: wideTextColumnMeta,
        cell: ({ row: { original: flow } }) =>
          // 削除済みの行は復元するまで開かない
          flow.deleted ? (
            <span className="flex flex-wrap items-center gap-2">
              {flow.name}
              <DeletedBadge />
            </span>
          ) : (
            <PanelLink param={PANEL_PARAM} id={flow.id}>
              <span className="font-medium">{flow.name}</span>
            </PanelLink>
          ),
      }),
      helper.accessor("updatedAt", {
        header: "更新日時",
        enableSorting: false,
        meta: { className: shortColumnClass },
        cell: ({ getValue }) => <DateTimeText value={getValue()} />,
      }),
      ...(showDeleted
        ? [
            helper.accessor("deletedAt", {
              header: "削除日時",
              enableSorting: false,
              meta: { className: shortColumnClass },
              cell: ({ getValue }) => <DateTimeText value={getValue()} />,
            }),
          ]
        : []),
      ...(isAdmin && !readOnly
        ? [
            helper.display({
              id: "actions",
              header: "操作",
              enableSorting: false,
              meta: rowActionsColumnMeta,
              cell: ({ row }) => (
                <RowActions flow={row.original} domainId={domain.id} onRestored={setRestoredId} />
              ),
            }),
          ]
        : []),
    ];
  }, [readOnly, showDeleted, isAdmin, domain.id]);

  return (
    <>
      <DataTable
        label="遷移フロー一覧"
        columns={columns}
        query={{
          ...page,
          error: query.data ? null : query.error,
          isPending: query.isPending,
          isFetching: query.isFetching,
          refetch: query.refetch,
        }}
        list={list}
        getRowId={(flow) => String(flow.id)}
        onRowActivate={(flow) => setPanel(String(flow.id))}
        isRowActivatable={isActive}
        currentRowId={panel?.id ?? null}
        highlightedRowId={restoredId}
        columnFilters={{
          name: {
            kind: "text",
            label: "名前",
            value: name,
            onChange: (value) => {
              void setName(value || null);
              list.setPage(1);
            },
          },
        }}
        emptyMessage="遷移フローはまだありません。"
        errorTitle="遷移フローの取得に失敗しました"
        getRowLabel={(flow) => flow.name}
        rowSelection={canBulkDelete ? selection.rowSelection : undefined}
        onRowSelectionChange={selection.setRowSelection}
        getRowSelectBlockedReason={selectBlockedReason}
        toolbarStart={
          canBulkDelete && (
            <BulkDeleteBar
              noun="遷移フロー"
              selected={selection.selectedItems.map(({ id, name }) => ({ id, name }))}
              total={query.data ? page.data.total : undefined}
              loading={query.isPending}
              pending={bulkDelete.isPending}
              remove={bulkDelete.mutateAsync}
              restore={undoDelete.mutate}
              onClear={selection.clearSelection}
              onApplied={selection.clearSelectionIfUnchanged}
            />
          )
        }
        toolbarEnd={
          canShowDeleted && (
            <Switch
              label="削除済みも表示"
              checked={showDeleted}
              onCheckedChange={(checked) => {
                void setDeletedParam(checked ? "include" : null);
                list.setPage(1);
              }}
            />
          )
        }
        actions={
          !readOnly && (
            <Button
              variant="primary"
              size="sm"
              icon={ActionIcons.create}
              // 編集中のパネルから追加へ開き替えるときは、保存していない入力を破棄してよいかを確かめる
              onClick={() => {
                if (panel?.id === null) return;
                void leavePanel(() => setPanel(NEW_PANEL));
              }}
            >
              遷移フローを追加
            </Button>
          )
        }
      />

      {liveStatus}
      {panel &&
        // 削除済みのドメインには追加できないので、URL で指定されても追加のパネルは開かない
        !(panel.id === null && readOnly) && (
          <FlowPanel
            // 追加と既存の遷移フローの間で切り替えたら、開き直したパネルとして作り直す（開いた要素と入力へのフォーカス）。
            // 既存の遷移フローどうしの前後の移動では作り直さない
            key={panel.id === null ? "new" : "flow"}
            domainId={domain.id}
            flowId={panel.id}
            readOnly={readOnly}
            onClose={() => setPanel(null)}
            onCreated={(created) => setPanel(String(created.id), { history: "replace" })}
            returnFocusTo={() => (panel.id === null ? null : findPanelLink(PANEL_PARAM, panel.id))}
            siblings={
              panel.id === null
                ? undefined
                : panelSiblings(page.data.items.filter(isActive), panel.id, (id) =>
                    setPanel(String(id)),
                  )
            }
          />
        )}
    </>
  );
};
