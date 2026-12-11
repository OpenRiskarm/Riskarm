import type { ScanRunEndpoint, ScanRunResponse } from "@riskarm/shared";
import { Paperclip } from "lucide-react";
import { parseAsString, useQueryState, useQueryStates } from "nuqs";
import type React from "react";
import { useMemo } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { Button } from "../../../shared/components/button";
import {
  createDataColumnHelper,
  DataTable,
  idCandidates,
  rowActionsColumnMeta,
  shortColumnClass,
  toFilterOptions,
  wideTruncatedColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { ErrorState } from "../../../shared/components/error-state";
import { useLiveStatus } from "../../../shared/components/live-status";
import { OneLineList } from "../../../shared/components/one-line-list";
import { DetailTitleLink, findPanelLink } from "../../../shared/components/panel-link";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { leavePanel, panelSiblings, SidePanel } from "../../../shared/components/side-panel";
import { domainPaths, useDomainOutlet } from "../../../shared/domain-outlet";
import { localPage, useLocalListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { includesText } from "../../../shared/utils/includes-text";
import { useAuth } from "../../auth/auth-context";
import { useUserOptionsQuery } from "../../users/use-users";
import {
  canDeleteRun,
  SCAN_RUN_DELETE_BODY,
  ScanRunPanel,
  scanRunName,
  useDeleteScanRunAction,
} from "../components/scan-run-panel";
import { useBulkDeleteScanRunsMutation, useScanRunsQuery } from "../use-scan-runs";

/** 開いているパネル。"new" は追加、数値は開く記録の id */
const SCAN_PANEL_PARAM = "scan";
const NEW_PANEL = "new";

function parsePanel(value: string | null): { runId: number | null } | null {
  if (value === null) return null;
  if (value === NEW_PANEL) return { runId: null };
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? { runId: id } : null;
}

const endpointText = (endpoint: ScanRunEndpoint) =>
  endpoint.deleted ? `${endpoint.label}（削除済み）` : endpoint.label;

/** 検索の値。記録はドメインの分をまとめて読むので、検索も画面で行う */
const FILTER_PARSERS = {
  tool: parseAsString.withDefault(""),
  createdBy: parseAsString.withDefault(""),
  /** 候補から選んだ作成者の id。createdBy（名前の部分一致）とは同時に持たない */
  createdById: parseAsString.withDefault(""),
  endpoint: parseAsString.withDefault(""),
};

const NO_RUNS: ScanRunResponse[] = [];

const helper = createDataColumnHelper<ScanRunResponse>();

const dataColumns = helper.columns([
  helper.accessor("tool", {
    header: "ツール",
    enableSorting: false,
    // ツールは自由入力なので、長い名前でも列の幅を変えない
    meta: { className: "w-56", truncate: true },
    cell: ({ row: { original: run } }) => (
      <DetailTitleLink
        to={domainPaths.scanRunDetail(run.domainId, run.id)}
        param={SCAN_PANEL_PARAM}
        id={run.id}
      >
        <span className="font-medium">{run.tool}</span>
      </DetailTitleLink>
    ),
  }),
  helper.accessor("executedAt", {
    header: "実行日時",
    enableSorting: false,
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => <DateTimeText value={getValue()} />,
  }),
  helper.accessor((run) => run.createdBy?.username ?? "-", {
    id: "createdBy",
    header: "作成者",
    enableSorting: false,
    meta: { className: shortColumnClass },
  }),
  helper.accessor("endpoints", {
    header: "対象エンドポイント",
    enableSorting: false,
    meta: wideTruncatedColumnMeta,
    cell: ({ getValue }) =>
      getValue().length === 0 ? (
        <span className="text-text-secondary">指定なし</span>
      ) : (
        <OneLineList items={getValue().map(endpointText)} className="font-mono text-xs" />
      ),
  }),
  helper.accessor("files", {
    header: "ファイル",
    enableSorting: false,
    meta: { className: `${shortColumnClass} tabular-nums` },
    cell: ({ getValue }) =>
      getValue().length > 0 && (
        <span className="inline-flex items-center gap-1">
          <Paperclip className="size-4 text-text-secondary" aria-hidden="true" />
          {getValue().length} 件
        </span>
      ),
  }),
]);

/** 行末の「…」メニュー。削除できない記録（ほかの人が作成した記録）では何も出さない */
const RowActions: React.FC<{ run: ScanRunResponse; onDeleted: (id: number) => void }> = ({
  run,
  onDeleted,
}) => {
  const action = useDeleteScanRunAction(run.domainId, run, false, () => onDeleted(run.id));
  return (
    action && <RowActionsMenu label={`スキャン記録 ${scanRunName(run)}の操作`} items={[action]} />
  );
};

/** スキャンなどの実行記録の一覧。ツールは自由入力なので、一覧にあるものから選んで検索する */
export const DomainScansTab: React.FC = () => {
  const { domain } = useDomainOutlet();
  const query = useScanRunsQuery(domain.id);
  const [filters, setFilters] = useQueryStates(FILTER_PARSERS);
  const [panelValue, setPanel] = useQueryState(SCAN_PANEL_PARAM, { history: "push" });
  const userOptions = useUserOptionsQuery();
  const panel = parsePanel(panelValue);
  const list = useLocalListParams();

  const runs = query.data ?? NO_RUNS;
  const toolOptions = useMemo(
    () => toFilterOptions([...new Set(runs.map((run) => run.tool))].sort()),
    [runs],
  );
  const shown = runs.filter(
    (run) =>
      (!filters.tool || run.tool === filters.tool) &&
      (!filters.createdBy || includesText(run.createdBy?.username ?? "", filters.createdBy)) &&
      (!filters.createdById || String(run.createdBy?.id) === filters.createdById) &&
      (!filters.endpoint ||
        run.endpoints.some((endpoint) => includesText(endpoint.label, filters.endpoint))),
  );
  const panelRun = panel?.runId ? runs.find((run) => run.id === panel.runId) : undefined;
  const page = localPage(shown, list.params);
  const { user } = useAuth();
  const selectBlockedReason = (run: ScanRunResponse) =>
    canDeleteRun(run, false, user) ? undefined : "自分が作成したスキャン記録だけを選べます";
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify([domain.id, list.params, filters]),
    items: page.data.items,
    getId: (run) => run.id,
    getSelectBlockedReason: selectBlockedReason,
    panelOpen: panel !== null,
    announce,
  });
  const bulkDelete = useBulkDeleteScanRunsMutation(domain.id);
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
                  run={row.original}
                  // 開いている記録を削除したら、見つからない旨のパネルを残さず閉じる。
                  // 応答を待つ間に別のパネルへ移っていることがあるので、応答の時点のパネルと比べる
                  onDeleted={(id) =>
                    void setPanel((current) => (current === String(id) ? null : current))
                  }
                />
              ),
            }),
          ],
    [readOnly, setPanel],
  );

  const setFilter = (next: Partial<Record<keyof typeof FILTER_PARSERS, string | null>>) => {
    setFilters(next);
    list.setPage(1);
  };
  const filter = (key: keyof typeof FILTER_PARSERS) => ({
    value: filters[key],
    onChange: (value: string) => setFilter({ [key]: value || null }),
  });

  return (
    <>
      <DataTable
        label="スキャン記録一覧"
        columns={columns}
        query={{
          ...page,
          error: query.data ? null : query.error,
          isPending: query.isPending,
          isFetching: query.isFetching,
          refetch: query.refetch,
        }}
        list={list}
        getRowId={(run) => String(run.id)}
        onRowActivate={(run) => setPanel(String(run.id))}
        currentRowId={panel?.runId ?? null}
        emptyMessage="スキャン記録はまだありません。"
        errorTitle="スキャン記録の取得に失敗しました"
        getRowLabel={(run) => run.tool}
        // 削除済みのドメインの記録は削除できないので、選択の列も出さない
        rowSelection={domain.deleted ? undefined : selection.rowSelection}
        onRowSelectionChange={selection.setRowSelection}
        getRowSelectBlockedReason={selectBlockedReason}
        toolbarStart={
          !domain.deleted && (
            <BulkDeleteBar
              noun="スキャン記録"
              body={SCAN_RUN_DELETE_BODY}
              selected={selection.selectedItems.map((run) => ({
                id: run.id,
                name: scanRunName(run),
              }))}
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
                if (panel?.runId === null) return;
                void leavePanel(() => setPanel(NEW_PANEL));
              }}
            >
              スキャン記録を追加
            </Button>
          )
        }
        columnFilters={{
          tool: { kind: "select", label: "ツール", options: toolOptions, ...filter("tool") },
          createdBy: {
            kind: "combobox",
            label: "作成者",
            ...idCandidates("ユーザー", userOptions),
            value: filters.createdBy,
            selectedId: filters.createdById,
            onChange: (text) => setFilter({ createdBy: text || null, createdById: null }),
            onSelect: (id) => setFilter({ createdBy: null, createdById: id || null }),
          },
          endpoints: { kind: "text", label: "対象エンドポイント", ...filter("endpoint") },
        }}
      />

      {liveStatus}
      {panel &&
        // 削除済みのドメインには追加できないので、URL で指定されても追加のパネルは開かない
        !(panel.runId === null && domain.deleted) &&
        (panel.runId === null || panelRun ? (
          <ScanRunPanel
            // 追加と既存の記録の間で切り替えたら、開き直したパネルとして作り直す（開いた要素と入力へのフォーカス）。
            // 既存の記録どうしの前後の移動では作り直さない
            key={panel.runId === null ? "new" : "run"}
            domainId={domain.id}
            run={panelRun ?? null}
            readOnly={domain.deleted}
            onClose={() => setPanel(null)}
            onCreated={(created) => setPanel(String(created.id), { history: "replace" })}
            onReload={async () => {
              const result = await query.refetch();
              if (result.error) throw result.error;
              return result.data?.find((run) => run.id === panel.runId);
            }}
            // 前後の記録へ移った後も、今の記録のリンクへ戻す
            returnFocusTo={() =>
              panel.runId === null ? null : findPanelLink(SCAN_PANEL_PARAM, panel.runId)
            }
            siblings={
              panelRun
                ? panelSiblings(page.data.items, panelRun.id, (id) => setPanel(String(id)))
                : undefined
            }
          />
        ) : (
          query.isSuccess && <ScanRunNotFoundPanel onClose={() => setPanel(null)} />
        ))}
    </>
  );
};

const ScanRunNotFoundPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <SidePanel title="スキャン記録" onClose={onClose}>
    <ErrorState error={null} notFoundMessage="スキャン記録が見つかりません。" fullPage={false} />
  </SidePanel>
);
