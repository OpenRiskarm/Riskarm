import type { CredentialResponse } from "@riskarm/shared";
import { parseAsString, useQueryState, useQueryStates } from "nuqs";
import type React from "react";
import { useMemo } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { Button } from "../../../shared/components/button";
import { CopyButton } from "../../../shared/components/copy-button";
import {
  createDataColumnHelper,
  DataTable,
  idCandidates,
  missingOptionLabel,
  rowActionsColumnMeta,
  shortColumnClass,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { ErrorState } from "../../../shared/components/error-state";
import { useLiveStatus } from "../../../shared/components/live-status";
import { findPanelLink, PanelLink } from "../../../shared/components/panel-link";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { leavePanel, panelSiblings, SidePanel } from "../../../shared/components/side-panel";
import { linkClass } from "../../../shared/components/styles";
import { useDomainOutlet } from "../../../shared/domain-outlet";
import { localPage, useLocalListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { useUserOptionsQuery } from "../../users/use-users";
import { CredentialPanel, useDeleteCredentialAction } from "../components/credential-panel";
import { credentialRoleOptions, filterCredentials } from "../credential-filters";
import { useBulkDeleteCredentialsMutation, useCredentialsQuery } from "../use-credentials";

/** 開いているパネル。"new" は追加、数値は開くアカウントの id */
const PANEL_PARAM = "credential";
const NEW_PANEL = "new";

function parsePanel(value: string | null): { id: number | null } | null {
  if (value === null) return null;
  if (value === NEW_PANEL) return { id: null };
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? { id } : null;
}

const NO_CREDENTIALS: CredentialResponse[] = [];

const helper = createDataColumnHelper<CredentialResponse>();

/** 検索の値。アカウントはドメインの分をまとめて読むので、検索も画面で行う */
const FILTER_PARSERS = {
  role: parseAsString.withDefault(""),
  username: parseAsString.withDefault(""),
  user: parseAsString.withDefault(""),
  /** 候補から選んだ使用者の id。user（名前の部分一致）とは同時に持たない */
  userId: parseAsString.withDefault(""),
};

/** 値を 1 行で省略し、コピーのボタンをセルの右端にそろえる。列の幅は列の className で決め、値の長さで変えない */
const CopyableValue: React.FC<{ value: string; label: string; children: React.ReactNode }> = ({
  value,
  label,
  children,
}) => (
  <span className="flex w-0 min-w-full items-center gap-2">
    {children}
    <span className="ml-auto shrink-0">
      <CopyButton value={value} label={label} inCell />
    </span>
  </span>
);

/** 行末の「…」メニュー。削除したら onDeleted に id を渡す */
const RowActions: React.FC<{
  credential: CredentialResponse;
  domainId: number;
  onDeleted: (id: number) => void;
}> = ({ credential, domainId, onDeleted }) => {
  const action = useDeleteCredentialAction(domainId, credential, () => onDeleted(credential.id));
  return <RowActionsMenu label={`アカウント ${credential.username} の操作`} items={[action]} />;
};

const dataColumns = helper.columns([
  helper.accessor((credential) => credential.role, {
    id: "role",
    header: "ロール",
    enableSorting: false,
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => {
      const role = getValue();
      if (!role) return <span className="text-text-secondary">なし</span>;
      return role.deleted ? `${role.name}（削除済み）` : role.name;
    },
  }),
  helper.accessor("username", {
    header: "ユーザー名",
    enableSorting: false,
    meta: { className: "w-96" },
    cell: ({ row: { original: credential } }) => (
      <CopyableValue
        value={credential.username}
        label={`${credential.username} のユーザー名をコピー`}
      >
        <PanelLink
          param={PANEL_PARAM}
          id={credential.id}
          title={credential.username}
          className={`${linkClass} min-w-0 truncate font-medium`}
        >
          {credential.username}
        </PanelLink>
      </CopyableValue>
    ),
  }),
  helper.accessor("password", {
    header: "パスワード",
    enableSorting: false,
    meta: { className: "w-48" },
    cell: ({ row: { original: credential } }) => (
      <CopyableValue
        value={credential.password}
        label={`${credential.username} のパスワードをコピー`}
      >
        <span className="min-w-0 truncate font-mono" title={credential.password}>
          {credential.password}
        </span>
      </CopyableValue>
    ),
  }),
  helper.accessor((credential) => credential.users.map((user) => user.username).join("、"), {
    id: "users",
    header: "使用者",
    enableSorting: false,
    meta: { className: "w-64", truncate: true },
    cell: ({ getValue }) => getValue() || <span className="text-text-secondary">指定なし</span>,
  }),
  helper.accessor("note", {
    header: "メモ",
    enableSorting: false,
    // パネルを開いている間は、パネルにメモの欄があるので隠す
    meta: { ...wideTextColumnMeta, hideWithPanel: true },
    cell: ({ getValue }) => (
      <span className="line-clamp-2 whitespace-pre-wrap" title={getValue()}>
        {getValue()}
      </span>
    ),
  }),
]);

/** 診断に使うアカウントの一覧。ロールとは別に、一時的なアカウントも含めて共有する */
export const DomainCredentialsTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const query = useCredentialsQuery(domain.id);
  const [filters, setFilters] = useQueryStates(FILTER_PARSERS);
  const [panelValue, setPanel] = useQueryState(PANEL_PARAM, { history: "push" });
  const userOptions = useUserOptionsQuery();
  const panel = parsePanel(panelValue);
  const list = useLocalListParams();

  const credentials = query.data ?? NO_CREDENTIALS;
  const roleOptions = useMemo(() => credentialRoleOptions(credentials), [credentials]);
  const panelCredential = panel?.id
    ? credentials.find((credential) => credential.id === panel.id)
    : undefined;
  const page = localPage(filterCredentials(credentials, filters), list.params);
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify([domain.id, list.params, filters]),
    items: page.data.items,
    getId: (credential) => credential.id,
    panelOpen: panel !== null,
    announce,
  });
  const bulkDelete = useBulkDeleteCredentialsMutation(domain.id);

  const setFilter = (next: Partial<Record<keyof typeof FILTER_PARSERS, string | null>>) => {
    setFilters(next);
    list.setPage(1);
  };
  const filter = (key: keyof typeof FILTER_PARSERS) => ({
    value: filters[key],
    onChange: (value: string) => setFilter({ [key]: value || null }),
  });

  const readOnly = domain.deleted;
  const columns = useMemo(
    () =>
      readOnly
        ? dataColumns
        : [
            ...dataColumns,
            helper.display({
              id: "actions",
              header: "操作",
              enableSorting: false,
              meta: rowActionsColumnMeta,
              cell: ({ row }) => (
                <RowActions
                  credential={row.original}
                  domainId={domain.id}
                  // 開いているアカウントを削除したら、見つからない旨のパネルを残さず閉じる。
                  // 応答を待つ間に別のパネルへ移っていることがあるので、応答の時点のパネルと比べる
                  onDeleted={(id) =>
                    void setPanel((current) => (current === String(id) ? null : current))
                  }
                />
              ),
            }),
          ],
    [readOnly, domain.id, setPanel],
  );

  return (
    <>
      <DataTable
        label="アカウント一覧"
        columns={columns}
        query={{
          ...page,
          error: query.data ? null : query.error,
          isPending: query.isPending,
          isFetching: query.isFetching,
          refetch: query.refetch,
        }}
        list={list}
        getRowId={(credential) => String(credential.id)}
        onRowActivate={(credential) => setPanel(String(credential.id))}
        currentRowId={panel?.id ?? null}
        columnFilters={{
          role: {
            kind: "select",
            label: "ロール",
            options: roleOptions,
            missingLabel: missingOptionLabel("ロール", query),
            ...filter("role"),
          },
          username: { kind: "text", label: "ユーザー名", ...filter("username") },
          users: {
            kind: "combobox",
            label: "使用者",
            ...idCandidates("ユーザー", userOptions),
            value: filters.user,
            selectedId: filters.userId,
            onChange: (text) => setFilter({ user: text || null, userId: null }),
            onSelect: (id) => setFilter({ user: null, userId: id || null }),
          },
        }}
        emptyMessage="アカウントはまだありません。"
        errorTitle="アカウントの取得に失敗しました"
        getRowLabel={(credential) => credential.username}
        // 削除済みのドメインのアカウントは削除できないので、選択の列も出さない
        rowSelection={domain.deleted ? undefined : selection.rowSelection}
        onRowSelectionChange={selection.setRowSelection}
        toolbarStart={
          !domain.deleted && (
            <BulkDeleteBar
              noun="アカウント"
              selected={selection.selectedItems.map((c) => ({ id: c.id, name: c.username }))}
              total={query.data ? page.data.total : undefined}
              loading={query.isPending}
              pending={bulkDelete.isPending}
              remove={bulkDelete.mutateAsync}
              onClear={selection.clearSelection}
              onApplied={selection.clearSelectionIfUnchanged}
            />
          )
        }
        actions={
          !domain.deleted && (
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
              アカウントを追加
            </Button>
          )
        }
      />

      {liveStatus}
      {panel &&
        // 削除済みのドメインには追加できないので、URL で指定されても追加のパネルは開かない
        !(panel.id === null && domain.deleted) &&
        (panel.id === null || panelCredential ? (
          <CredentialPanel
            // 追加と既存のアカウントの間で切り替えたら、開き直したパネルとして作り直す
            key={panel.id === null ? "new" : "credential"}
            domainId={domain.id}
            credential={panelCredential ?? null}
            readOnly={domain.deleted}
            onClose={() => setPanel(null)}
            onCreated={(created) => setPanel(String(created.id), { history: "replace" })}
            returnFocusTo={() => (panel.id === null ? null : findPanelLink(PANEL_PARAM, panel.id))}
            siblings={
              panelCredential
                ? panelSiblings(page.data.items, panelCredential.id, (id) => setPanel(String(id)))
                : undefined
            }
          />
        ) : (
          query.isSuccess && (
            <SidePanel title="アカウント" onClose={() => setPanel(null)}>
              <ErrorState
                error={null}
                notFoundMessage="アカウントが見つかりません。"
                fullPage={false}
              />
            </SidePanel>
          )
        ))}
    </>
  );
};
