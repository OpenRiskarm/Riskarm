import {
  ENDPOINT_SOURCE_LABELS,
  type EndpointListResponse,
  endpointSourceValues,
  httpMethodValues,
  domainOrigin as originOfDomain,
  type SortOrder,
} from "@riskarm/shared";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { DeletedBadge } from "../../../shared/components/badge";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { Button, ButtonLink } from "../../../shared/components/button";
import {
  createDataColumnHelper,
  DataTable,
  missingOptionLabel,
  rowActionsColumnMeta,
  shortColumnClass,
  toFilterOptions,
  wideTruncatedColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { useLiveStatus } from "../../../shared/components/live-status";
import { PanelLink } from "../../../shared/components/panel-link";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { leavePanel, panelSiblings } from "../../../shared/components/side-panel";
import { linkClass } from "../../../shared/components/styles";
import { Switch } from "../../../shared/components/switch";
import { domainPaths } from "../../../shared/domain-outlet";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { useListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { useAuth } from "../../auth/auth-context";
import { assigneeOptions } from "../../users/assignee-options";
import { useUserOptionsQuery } from "../../users/use-users";
import { formatParameters } from "../endpoint-import";
import {
  useBulkDeleteEndpointsMutation,
  useBulkRestoreEndpointsMutation,
  useDeleteEndpointMutation,
  useEndpointsQuery,
  useRestoreEndpointMutation,
} from "../use-endpoints";
import {
  ENDPOINT_PANEL_PARAM,
  EndpointFormPanel,
  type EndpointRelatedSection,
} from "./endpoint-form-panel";

const NO_ENDPOINTS: EndpointRow[] = [];

/** 削除済みの行は一括削除の対象にしない（行の「…」から復元する） */
const selectBlockedReason = (endpoint: EndpointRow) =>
  endpoint.deleted ? "削除済みのエンドポイントは選べません" : undefined;

const ACTIVE_SORT_KEYS = ["path", "method", "origin", "createdAt", "updatedAt"] as const;
// 削除日時の列は削除済みも表示しているときだけある
const DELETED_SORT_KEYS = [...ACTIVE_SORT_KEYS, "deletedAt"] as const;
const DEFAULT_SORT: { sort: (typeof DELETED_SORT_KEYS)[number]; order: SortOrder } = {
  sort: "path",
  order: "asc",
};
/** 削除済みも表示するか（`?deleted=include`、管理者だけ）。値はサーバーの指定と同じにする */
const DELETED_PARAM = parseAsStringLiteral(["include"] as const);
/** 復元した行の背景を変えておく時間 */
const RESTORED_HIGHLIGHT_MS = 600;

/** 開いているパネル。"new" は追加、数値は編集するエンドポイントの id */
const PANEL_PARAM = ENDPOINT_PANEL_PARAM;
const NEW_PANEL = "new";

/** パネルの値を、編集する id（追加なら null）にする。読めない値ならパネルを開かない */
function parsePanel(value: string | null): { endpointId: number | null } | null {
  if (value === null) return null;
  if (value === NEW_PANEL) return { endpointId: null };
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? { endpointId: id } : null;
}

/** 一覧の行。label は削除の確認や操作の名前に使う、オリジンを補った表記 */
type EndpointRow = EndpointListResponse["items"][number];

const RowActions: React.FC<{
  endpoint: EndpointRow;
  domainId: number;
  /** 復元して一覧を取り直し終えたときに呼ぶ */
  onRestored: (id: number) => void;
}> = ({ endpoint, domainId, onRestored }) => {
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteEndpointMutation(domainId);
  const restoreMutation = useRestoreEndpointMutation(domainId);
  const { label } = endpoint;

  return (
    <RowActionsMenu
      label={`エンドポイント ${label} の操作`}
      items={[
        endpoint.deleted
          ? {
              label: "復元",
              icon: ActionIcons.restore,
              pending: restoreMutation.isPending,
              onSelect: () =>
                restoreMutation.mutate(endpoint.id, { onSuccess: () => onRestored(endpoint.id) }),
            }
          : deleteAction({
              title: `エンドポイント「${label}」を削除してもよろしいですか？`,
              pending: deleteMutation.isPending,
              onConfirm: () => deleteMutation.mutate(endpoint.id),
            }),
      ]}
    />
  );
};

interface EndpointTableProps {
  domainId: number;
  domainUrl: string;
  /** 削除済みドメインでは追加・編集・削除をさせない */
  readOnly: boolean;
  relatedSection: EndpointRelatedSection;
}

const FILTER_KEYS = [
  "method",
  "path",
  "origin",
  "description",
  "parameters",
  "source",
  "assignee",
  "assigneeUserId",
] as const;
const METHOD_OPTIONS = toFilterOptions(httpMethodValues);
const SOURCE_OPTIONS = endpointSourceValues.map((value) => ({
  value,
  label: ENDPOINT_SOURCE_LABELS[value],
}));

/**
 * ドメインのエンドポイント一覧と、作成・編集のパネル。
 * 管理者は削除済みの行も合わせて表示して復元できる。状態はすべて URL に持つ。
 */
export const EndpointTable: React.FC<EndpointTableProps> = ({
  domainId,
  domainUrl,
  readOnly,
  relatedSection,
}) => {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const [deletedParam, setDeletedParam] = useQueryState("deleted", DELETED_PARAM);
  // 削除済みだけを表示していた頃の URL（?view=deleted）は、削除済みも表示に読み替える。
  // URL を書き換える前の描画から削除済みも含めて取得し、一覧を 2 回読まない
  const [legacyView, setLegacyView] = useQueryState("view");
  // 削除済みのドメインでは復元させないので、管理者にも削除済みを表示させない
  const canShowDeleted = isAdmin && !readOnly;
  const showDeleted = canShowDeleted && (deletedParam === "include" || legacyView === "deleted");
  useEffect(() => {
    if (legacyView === null) return;
    setLegacyView(null, { history: "replace" });
    if (legacyView === "deleted") void setDeletedParam("include", { history: "replace" });
  }, [legacyView, setLegacyView, setDeletedParam]);
  const [restoredId, setRestoredId] = useState<number | null>(null);
  useEffect(() => {
    if (restoredId === null) return;
    const timer = setTimeout(() => setRestoredId(null), RESTORED_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [restoredId]);
  const list = useListParams<(typeof DELETED_SORT_KEYS)[number], (typeof FILTER_KEYS)[number]>(
    showDeleted ? DELETED_SORT_KEYS : ACTIVE_SORT_KEYS,
    DEFAULT_SORT,
    FILTER_KEYS,
  );
  const [panelValue, setPanel] = useQueryState(PANEL_PARAM);
  const panel = parsePanel(panelValue);
  const query = useEndpointsQuery(domainId, list.params, showDeleted ? "include" : undefined);
  const users = useUserOptionsQuery();
  const userNames = useMemo(
    () => new Map((users.data ?? []).map((user) => [user.id, user.label])),
    [users.data],
  );
  const missingAssigneeLabel = missingOptionLabel("担当者", users);
  const domainOrigin = originOfDomain(domainUrl);
  const canEdit = !readOnly;
  // 削除は管理者だけが行える。削除済みのドメインでは選択の列も出さない
  const canBulkDelete = isAdmin && !readOnly;
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify([domainId, list.params, showDeleted]),
    items: query.data?.items ?? NO_ENDPOINTS,
    getId: (endpoint) => endpoint.id,
    getSelectBlockedReason: selectBlockedReason,
    panelOpen: panel !== null,
    announce,
  });
  const bulkDelete = useBulkDeleteEndpointsMutation(domainId);
  const undoDelete = useBulkRestoreEndpointsMutation(domainId);
  const toggleDeleted = (checked: boolean) => {
    void setDeletedParam(checked ? "include" : null);
    // 削除日時の列は「削除済みも表示」がオンのときにしか無いので、その並びは既定に戻す
    if (!checked && list.params.sort === "deletedAt") {
      list.setSort(DEFAULT_SORT.sort, DEFAULT_SORT.order);
    } else {
      list.setPage(1);
    }
  };
  // 編集中のパネルから追加へ開き替えるときは、保存していない入力を破棄してよいかを確かめる
  const openNewPanel = () => {
    if (panel?.endpointId === null) return;
    void leavePanel(() => setPanel(NEW_PANEL, { history: "push" }));
  };

  const columns = useMemo(() => {
    const helper = createDataColumnHelper<EndpointRow>();
    const shortColumnMeta = { className: shortColumnClass };
    return [
      helper.accessor("method", {
        id: "method",
        header: "メソッド",
        meta: shortColumnMeta,
        cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
      }),
      helper.accessor("path", {
        id: "path",
        header: "パス",
        // パスは途中で折り返さず 1 行で省略する。パネルを開いて表が狭くなっても列の幅を min-w-48 より狭くしない。
        // 削除済みの行と削除済みのドメインの行も、省略した全文をパネルで読めるようリンクにする（見るだけのパネルを開く）
        meta: wideTruncatedColumnMeta,
        cell: ({ row: { original: endpoint } }) =>
          endpoint.deleted ? (
            <span className="flex items-center gap-2">
              <PanelLink
                param={PANEL_PARAM}
                id={endpoint.id}
                className={`${linkClass} min-w-0 truncate font-mono`}
              >
                {endpoint.path}
              </PanelLink>
              <DeletedBadge />
            </span>
          ) : (
            <PanelLink
              param={PANEL_PARAM}
              id={endpoint.id}
              className={`${linkClass} font-mono`}
              aria-label={canEdit ? `${endpoint.label} を編集` : undefined}
            >
              {endpoint.path}
            </PanelLink>
          ),
      }),
      helper.accessor("origin", {
        id: "origin",
        header: "オリジン",
        // パネルを開いている間は、パネルにオリジンの欄があるので隠す
        meta: { className: "w-56", truncate: true, hideWithPanel: true },
        cell: ({ getValue }) =>
          getValue() || (
            <span className="text-text-secondary" title={domainOrigin}>
              {domainOrigin}
            </span>
          ),
      }),
      helper.accessor("description", {
        header: "説明",
        enableSorting: false,
        meta: { className: "w-64" },
        cell: ({ getValue }) => (
          <span className="line-clamp-2" title={getValue()}>
            {getValue()}
          </span>
        ),
      }),
      helper.accessor("parameters", {
        header: "パラメータ",
        enableSorting: false,
        meta: { className: "w-56", hideWithPanel: true },
        cell: ({ getValue }) => (
          <span className="line-clamp-2 text-text-secondary">{formatParameters(getValue())}</span>
        ),
      }),
      helper.accessor("source", {
        header: "登録方法",
        enableSorting: false,
        meta: { className: shortColumnClass, hideWithPanel: true },
        cell: ({ getValue }) => ENDPOINT_SOURCE_LABELS[getValue()],
      }),
      helper.accessor("assigneeUserId", {
        id: "assignee",
        header: "担当者",
        enableSorting: false,
        meta: shortColumnMeta,
        cell: ({ getValue }) => {
          const id = getValue();
          if (id === null) return <span className="text-text-secondary">未割当</span>;
          return (
            userNames.get(id) ?? <span className="text-text-secondary">{missingAssigneeLabel}</span>
          );
        },
      }),
      ...(showDeleted
        ? [
            helper.accessor("deletedAt", {
              id: "deletedAt",
              header: "削除日時",
              meta: shortColumnMeta,
              sortDescFirst: true,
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
                <RowActions
                  endpoint={row.original}
                  domainId={domainId}
                  onRestored={setRestoredId}
                />
              ),
            }),
          ]
        : []),
    ];
  }, [
    canEdit,
    domainOrigin,
    isAdmin,
    readOnly,
    domainId,
    showDeleted,
    userNames,
    missingAssigneeLabel,
  ]);

  return (
    <>
      <DataTable
        label="エンドポイント一覧"
        columns={columns}
        query={query}
        list={list}
        getRowId={(endpoint) => String(endpoint.id)}
        currentRowId={panel?.endpointId ?? null}
        // 他の一覧と同じく行のどこを押してもパネルを開く。削除済みの行と削除済みのドメインでは見るだけのパネルを開く
        onRowActivate={(endpoint) => setPanel(String(endpoint.id), { history: "push" })}
        emptyMessage="エンドポイントはまだありません。"
        // 復元した行は、一覧を取り直してから少しの間だけ背景を変えて示す
        highlightedRowId={restoredId}
        errorTitle="エンドポイントの取得に失敗しました"
        getRowLabel={(endpoint) => endpoint.label}
        rowSelection={canBulkDelete ? selection.rowSelection : undefined}
        onRowSelectionChange={selection.setRowSelection}
        getRowSelectBlockedReason={selectBlockedReason}
        toolbarStart={
          canBulkDelete && (
            <BulkDeleteBar
              noun="エンドポイント"
              selected={selection.selectedItems.map(({ id, label }) => ({ id, name: label }))}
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
        // 削除済みドメインはサーバーが追加・更新・復元を受け付けないので、一覧を見せるだけにする
        toolbarEnd={
          !readOnly &&
          canShowDeleted && (
            <Switch label="削除済みも表示" checked={showDeleted} onCheckedChange={toggleDeleted} />
          )
        }
        actions={
          !readOnly && (
            <>
              <ButtonLink
                to={domainPaths.endpointImport(domainId)}
                size="sm"
                variant="secondary"
                outline
                icon={ActionIcons.import}
              >
                インポート
              </ButtonLink>
              <Button variant="primary" size="sm" icon={ActionIcons.create} onClick={openNewPanel}>
                エンドポイントを追加
              </Button>
            </>
          )
        }
        columnFilters={{
          method: {
            kind: "select",
            label: "メソッド",
            options: METHOD_OPTIONS,
            ...list.filter("method"),
          },
          path: { kind: "text", label: "パス", ...list.filter("path") },
          origin: { kind: "text", label: "オリジン", ...list.filter("origin") },
          description: { kind: "text", label: "説明", ...list.filter("description") },
          parameters: { kind: "text", label: "パラメータ", ...list.filter("parameters") },
          source: {
            kind: "select",
            label: "登録方法",
            options: SOURCE_OPTIONS,
            ...list.filter("source"),
          },
          assignee: {
            kind: "combobox",
            label: "担当者",
            options: assigneeOptions(users.data ?? []),
            missingLabel: missingAssigneeLabel,
            ...list.comboboxFilter("assignee", "assigneeUserId"),
          },
        }}
      />
      {liveStatus}
      {panel &&
        // 削除済みのドメインには追加できないので、URL で指定されても追加のパネルは開かない
        !(panel.endpointId === null && readOnly) && (
          <EndpointFormPanel
            // 追加と編集の間で切り替えたら、開き直したパネルとして作り直す（開いた要素と入力へのフォーカス）。
            // 編集どうしの前後の移動では作り直さない
            key={panel.endpointId === null ? "new" : "edit"}
            domainId={domainId}
            domainUrl={domainUrl}
            endpointId={panel.endpointId}
            readOnly={readOnly}
            relatedSection={relatedSection}
            // 開くときと同じく履歴に積み、戻る操作で開き直せるようにする
            onClose={() => setPanel(null, { history: "push" })}
            siblings={
              panel.endpointId === null
                ? undefined
                : panelSiblings(query.data?.items, panel.endpointId, (id) =>
                    setPanel(String(id), { history: "push" }),
                  )
            }
          />
        )}
    </>
  );
};
