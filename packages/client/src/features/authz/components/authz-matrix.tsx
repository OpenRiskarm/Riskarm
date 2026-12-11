import {
  AUTHZ_TARGET_LABELS,
  AuthzActual,
  type AuthzMatrixPageResponse,
  type AuthzRow,
  AuthzTarget,
  authzCellKey,
  authzRowKey,
  authzRowLabel,
  authzRows,
  displayedCellKey,
  type EndpointSummary,
  endpointLabel,
  isAuthzMismatch,
} from "@riskarm/shared";
import { FileWarning, ListRestart, TriangleAlert } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import type React from "react";
import { useId, useLayoutEffect, useMemo } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, ButtonLink } from "../../../shared/components/button";
import { EmptyState } from "../../../shared/components/empty-state";
import { ErrorState } from "../../../shared/components/error-state";
import { Legend, type LegendGroup } from "../../../shared/components/legend";
import { ListActionBar } from "../../../shared/components/list-action-bar";
import { useLiveStatus } from "../../../shared/components/live-status";
import { ShortcutHint } from "../../../shared/components/shortcut-hint";
import { SkeletonBlock } from "../../../shared/components/skeleton";
import { fillColumnClass } from "../../../shared/components/styles";
import { Switch } from "../../../shared/components/switch";
import {
  TableScroll,
  TableToolbar,
  ToolbarGroup,
  ToolbarSortSelect,
} from "../../../shared/components/table";
import { domainPaths } from "../../../shared/domain-outlet";
import {
  RESORT_UNNEEDED_REASON,
  sortByCountsDesc,
  useFrozenOrder,
} from "../../../shared/hooks/use-frozen-order";
import {
  digitShortcutHints,
  type GridPosition,
  type GridShortcut,
  useGridNavigation,
} from "../../../shared/hooks/use-grid-navigation";
import type { AuthzCell, AuthzCellKey, AuthzCellPatch } from "../api";
import {
  emptyCell,
  useAuthzMatrixQuery,
  useDeletedRolesQuery,
  useUpsertAuthzCellMutation,
} from "../use-authz";
import {
  ACTUAL_CHOICES,
  type AuthzChoice,
  actualChoice,
  EXPECTATION_CHOICES,
  expectationChoice,
  fromExpectationChoice,
} from "./authz-values";
import { focusPendingAddRole, RestoreRoleButton, RoleHeaderMenu } from "./role-actions";

/** 行の並び（`?sort=mismatch`）。既定のエンドポイント順は URL に残さない */
const ROW_SORT_PARAM = parseAsStringLiteral(["endpoint", "mismatch"] as const).withDefault(
  "endpoint",
);
type RowSort = "endpoint" | "mismatch";
/** 削除済みのロールも表示するか（`?deleted=include`、管理者だけ）。エンドポイントの一覧と同じ値にする */
const DELETED_PARAM = parseAsStringLiteral(["include"] as const);
const NO_ENDPOINTS: EndpointSummary[] = [];
const NO_ROLES: AuthzMatrixPageResponse["roles"] = [];
const NO_SPLIT: number[] = [];

interface AuthzMatrixProps {
  domainId: number;
  /** 削除済みのドメインでは値もロールも変えさせない */
  readOnly: boolean;
  isAdmin: boolean;
  /** パネルで開いているセル */
  selected: AuthzCellKey | null;
  onOpen: (key: AuthzCellKey) => void;
  onAddRole: () => void;
}

/** エンドポイント × ロールの期待と結果。不一致のセルは色・アイコン・文字で示す */
export const AuthzMatrix: React.FC<AuthzMatrixProps> = ({
  domainId,
  readOnly,
  isAdmin,
  selected,
  onOpen,
  onAddRole,
}) => {
  const query = useAuthzMatrixQuery(domainId);
  // 削除済みのロールは管理者が復元するためだけに右端に並べる。セルは出さず、並べ替えにも含めない
  const canRestoreRoles = isAdmin && !readOnly;
  const [deletedParam, setDeletedParam] = useQueryState("deleted", DELETED_PARAM);
  const showDeletedRoles = deletedParam === "include";
  const deletedRolesQuery = useDeletedRolesQuery(domainId, canRestoreRoles && showDeletedRoles);
  const deletedRoles = (canRestoreRoles && showDeletedRoles && deletedRolesQuery.data) || [];
  const mutation = useUpsertAuthzCellMutation(domainId);
  const { announce, region } = useLiveStatus();
  const data = query.data;
  const roles = data?.roles ?? NO_ROLES;
  const [rowSort, setRowSort] = useQueryState("sort", ROW_SORT_PARAM);

  const cellByKey = useMemo(
    () => new Map((data?.cells ?? []).map((cell) => [authzCellKey(cell), cell])),
    [data?.cells],
  );
  // 発生箇所で Finding を紐づけたセル
  const linkedKeys = useMemo(
    () => new Set((data?.findings ?? []).map(authzCellKey)),
    [data?.findings],
  );
  // 不一致の数、次に期待を決めたのに未確認のセルの数で並べた行。
  // 分割したエンドポイントは 2 行の合計で並べ、2 行を離さない
  const sortedEndpoints = useMemo(() => {
    if (rowSort === "endpoint" || !data) return null;
    const cellAt = (key: AuthzCellKey) => cellByKey.get(authzCellKey(key)) ?? emptyCell(key);
    return sortByCountsDesc(data.endpoints, (endpoint) => {
      const cells = authzRows([endpoint], data.splitEndpointIds).flatMap(({ target }) =>
        data.roles.map((role) => cellAt({ endpointId: endpoint.id, roleId: role.id, target })),
      );
      return [
        cells.filter(isAuthzMismatch).length,
        cells.filter((cell) => cell.expected !== null && cell.actual === AuthzActual.UNVERIFIED)
          .length,
      ];
    });
  }, [rowSort, data, cellByKey]);
  const {
    ordered: endpoints,
    stale: orderStale,
    refresh: refreshOrder,
  } = useFrozenOrder(
    data?.endpoints ?? NO_ENDPOINTS,
    sortedEndpoints,
    `${rowSort}|${Boolean(data)}`,
  );
  const splitEndpointIds = data?.splitEndpointIds ?? NO_SPLIT;
  const rows = useMemo(() => authzRows(endpoints, splitEndpointIds), [endpoints, splitEndpointIds]);
  // パネルが表示しているセル（分割していないエンドポイントの他の利用者のデータは自分のデータ）
  const selectedKey = selected && authzCellKey(displayedCellKey(selected, splitEndpointIds));
  const keyAt = ({ row, col }: GridPosition): AuthzCellKey | undefined => {
    const target = rows[row];
    const role = roles[col];
    return target && role
      ? { endpointId: target.endpoint.id, roleId: role.id, target: target.target }
      : undefined;
  };
  const cellOf = (key: AuthzCellKey): AuthzCell =>
    cellByKey.get(authzCellKey(key)) ?? emptyCell(key);

  const update = (position: GridPosition, patch: AuthzCellPatch, label: string) => {
    const key = keyAt(position);
    if (!key) return;
    const before = isAuthzMismatch(cellOf(key));
    const after = isAuthzMismatch({ ...cellOf(key), ...patch });
    mutation.mutate({ key, patch });
    const suffix = after ? "。期待と結果が不一致です" : before ? "。不一致は解消しました" : "";
    announce(`${label}にしました${suffix}`);
  };
  // 結果は数字キー、期待は Shift と数字キー。診断項目のマトリクスの
  // 「数字キーは結果、Shift と数字キーは事前に決める値」と同じ割当にする
  const shortcuts: GridShortcut[] = readOnly
    ? []
    : [
        ...ACTUAL_CHOICES.map((choice, index) => ({
          code: `Digit${index + 1}`,
          keys: `${index + 1}`,
          label: `結果を「${choice.label}」にする`,
          run: (position: GridPosition) =>
            update(position, { actual: choice.value }, `結果を「${choice.label}」`),
        })),
        ...EXPECTATION_CHOICES.map((choice, index) => ({
          code: `Digit${index + 1}`,
          shift: true,
          keys: `Shift+${index + 1}`,
          label: `期待を「${choice.label}」にする`,
          run: (position: GridPosition) =>
            update(
              position,
              { expected: fromExpectationChoice(choice.value) },
              `期待を「${choice.label}」`,
            ),
        })),
      ];
  const rowKeys = useMemo(() => rows.map(authzRowKey), [rows]);
  const colKeys = useMemo(() => roles.map((role) => role.id), [roles]);
  const grid = useGridNavigation({
    rowKeys,
    colKeys,
    activateLabel: "パネルで開く",
    hintShortcuts: readOnly
      ? []
      : digitShortcutHints(
          { label: "結果", count: ACTUAL_CHOICES.length },
          { label: "期待", count: EXPECTATION_CHOICES.length },
        ),
    onActivate: (position) => {
      const key = keyAt(position);
      if (key) onOpen(key);
    },
    shortcuts,
  });

  const addRoleId = useId();
  useLayoutEffect(() => focusPendingAddRole(document.getElementById(addRoleId)));
  // 空の状態では「ロールを追加」を空の状態の操作に並べ、下の行には出さない
  const addRoleInEmptyState = !readOnly && (
    <Button
      id={addRoleId}
      icon={ActionIcons.create}
      variant="secondary"
      outline
      onClick={onAddRole}
    >
      ロールを追加
    </Button>
  );
  const emptyState =
    endpoints.length === 0 ? (
      <EmptyState
        message="エンドポイントはまだありません。"
        action={
          !readOnly && (
            <div className="flex gap-2">
              <ButtonLink
                to={domainPaths.endpointImport(domainId)}
                variant="secondary"
                outline
                icon={ActionIcons.import}
              >
                エンドポイントをインポート
              </ButtonLink>
              {addRoleInEmptyState}
            </div>
          )
        }
      />
    ) : roles.length === 0 ? (
      <EmptyState message="ロールはまだありません。" action={addRoleInEmptyState} />
    ) : null;
  // 空と分かったら、表のための並べ替え・凡例・キー操作を出さない。
  // 読み込み中は出しておき、多くを占める空でないドメインで行の高さや Switch の位置を変えない
  const showGridControls = data === undefined || emptyState === null;
  const legend = showGridControls
    ? deletedRoles.length > 0
      ? LEGEND_WITH_DELETED_ROLES
      : AUTHZ_LEGEND
    : deletedRoles.length > 0
      ? [DELETED_ROLE_LEGEND]
      : null;

  return (
    // ツールバーは一覧と同じく本文の幅に広げ、右端を本文の右端にそろえる
    <section aria-label="認可マトリクス" data-fill-screen className={`gap-3 ${fillColumnClass}`}>
      {(showGridControls || canRestoreRoles) && (
        <TableToolbar
          start={
            showGridControls && (
              <ToolbarGroup>
                <ToolbarSortSelect
                  value={rowSort}
                  onChange={(event) => {
                    const next = event.target.value as RowSort;
                    void setRowSort(next === "endpoint" ? null : next);
                  }}
                >
                  <option value="endpoint">エンドポイント順</option>
                  <option value="mismatch">不一致の多い順</option>
                </ToolbarSortSelect>
                <Button
                  size="sm"
                  variant="secondary"
                  outline
                  icon={ListRestart}
                  disabledReason={orderStale ? undefined : RESORT_UNNEEDED_REASON}
                  onClick={() => {
                    // 最後にいたセルへフォーカスを戻す。行が動いても、そのセルまでスクロールする
                    grid.focusActiveCell();
                    refreshOrder();
                    announce("並べ直しました");
                  }}
                >
                  並べ直す
                </Button>
              </ToolbarGroup>
            )
          }
          end={
            canRestoreRoles && (
              <Switch
                label="削除済みも表示"
                checked={showDeletedRoles}
                onCheckedChange={(checked) => void setDeletedParam(checked ? "include" : null)}
              />
            )
          }
        />
      )}
      {/* 表から下の操作の行までは表の幅に合わせて縮める */}
      <div className={`w-fit max-w-full gap-3 ${fillColumnClass}`}>
        {/* 凡例は表の幅の中で折り返す。凡例の幅に合わせると、表の右に空の列が出る */}
        {legend && (
          <div className="w-0 min-w-full">
            <Legend groups={legend} />
          </div>
        )}
        {canRestoreRoles &&
          showDeletedRoles &&
          !deletedRolesQuery.data &&
          deletedRolesQuery.error && (
            <ErrorState
              title="削除済みのロールを取得できませんでした"
              error={deletedRolesQuery.error}
              fullPage={false}
              onRetry={() => deletedRolesQuery.refetch()}
            />
          )}

        {!data && query.error ? (
          <ErrorState
            title="認可マトリクスを取得できませんでした"
            error={query.error}
            onRetry={() => query.refetch()}
          />
        ) : !data ? (
          <SkeletonBlock rowClassName="h-10 w-full" />
        ) : (
          <>
            {emptyState}
            {/* エンドポイントが無くても、ロールがあれば列見出しを出し、ロールの確認・操作・復元をできるようにする */}
            {(roles.length > 0 || deletedRoles.length > 0) && (
              // 固定した見出しの下にフォーカスしたセルが隠れないよう、見出しの大きさだけ scroll-padding を取る
              <TableScroll className="min-h-0 max-h-table scroll-pt-14 scroll-pl-64 overflow-auto border border-border">
                {/* WAI-ARIA の grid パターン。キー操作は useGridNavigation が table でまとめて受ける */}
                <table
                  // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: 表を grid として操作させる
                  role="grid"
                  aria-label="認可マトリクス"
                  className="w-full border-separate border-spacing-0 text-sm"
                  {...grid.gridProps}
                >
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        className="sticky top-0 left-0 z-20 h-14 w-64 min-w-64 max-w-64 border-r border-b border-border bg-surface-raised px-3 py-2 text-left font-medium text-text-secondary"
                      >
                        エンドポイント
                      </th>
                      {roles.map((role, index) => (
                        <th
                          key={role.id}
                          scope="col"
                          // 見出しの名前をロール名だけにする（中の操作ボタンの名前を含めない）
                          aria-label={role.name}
                          className="sticky top-0 z-10 h-14 w-40 min-w-40 border-b border-border bg-surface-raised px-2 py-2 text-left font-medium text-text-primary"
                        >
                          {/* w-0 min-w-full で長いロール名が列を広げないようにし、列の幅を w-40 にそろえる */}
                          <div className="flex w-0 min-w-full items-center gap-1">
                            <span className="min-w-0 flex-1 truncate" title={role.name}>
                              {role.name}
                            </span>
                            {!readOnly && (
                              <RoleHeaderMenu
                                domainId={domainId}
                                roles={roles}
                                index={index}
                                isAdmin={isAdmin}
                                announce={announce}
                                fallbackFocusId={addRoleId}
                              />
                            )}
                          </div>
                        </th>
                      ))}
                      {deletedRoles.map((role) => (
                        <th
                          key={role.id}
                          scope="col"
                          aria-label={`${role.name}（削除済み）`}
                          className="sticky top-0 z-10 h-14 w-40 min-w-40 border-b border-border bg-surface-sunken px-2 py-2 text-left font-medium text-text-secondary"
                        >
                          {/* 削除済みは列の背景と斜線で示す。名前の幅と位置は有効な列とそろえる */}
                          <div className="flex w-0 min-w-full items-center gap-1">
                            <span className="min-w-0 flex-1 truncate" title={role.name}>
                              {role.name}
                            </span>
                            <RestoreRoleButton
                              domainId={domainId}
                              role={role}
                              fallbackFocusId={addRoleId}
                            />
                          </div>
                        </th>
                      ))}
                      {/* 下の操作の行より表が狭いときに残りの幅を受ける列。ロール列を w-40 にとどめ、セルに大きな空きを作らない */}
                      <td
                        role="presentation"
                        className="sticky top-0 z-10 border-b border-border bg-surface-raised"
                      />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ endpoint, target, split }, row) => (
                      <tr key={authzRowKey({ endpoint, target })}>
                        <th
                          scope="row"
                          title={authzRowLabel(endpointLabel(endpoint), { target, split })}
                          // 他の利用者のデータの行は対象だけを出すので、読み上げにエンドポイントを含める
                          aria-label={authzRowName({ endpoint, target, split })}
                          className="sticky left-0 z-10 w-64 min-w-64 max-w-64 border-r border-b border-border bg-surface-raised px-3 py-1 text-left font-normal"
                        >
                          <AuthzRowHeading endpoint={endpoint} target={target} split={split} />
                        </th>
                        {roles.map((role, col) => {
                          const key = { endpointId: endpoint.id, roleId: role.id, target };
                          const cell = cellOf(key);
                          return (
                            // tabIndex は getCellProps が付け、キー操作は table の onKeyDown が受ける。
                            // 暗黙のロールが cell のままの支援技術があるので gridcell を明示する
                            // biome-ignore lint/a11y/useFocusableInteractive: tabIndex は getCellProps で付ける
                            // biome-ignore lint/a11y/useKeyWithClickEvents: キー操作は table の onKeyDown で受ける
                            <td
                              key={role.id}
                              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: grid パターンのセル
                              role="gridcell"
                              {...grid.getCellProps(row, col)}
                              aria-selected={selectedKey === authzCellKey(key)}
                              // パネルを閉じたときに戻るフォーカスの先
                              data-authz-cell={authzCellKey(key)}
                              onClick={() => onOpen(key)}
                              className="cursor-pointer border-b border-border p-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset aria-selected:outline-2 aria-selected:outline-dashed aria-selected:outline-text-primary aria-selected:-outline-offset-4"
                            >
                              <AuthzCellMark
                                cell={cell}
                                hasFinding={linkedKeys.has(authzCellKey(key))}
                              />
                            </td>
                          );
                        })}
                        {/* 削除済みのロールの列は 1 つのセルで縦に埋め、期待と結果のセルを出さない */}
                        {row === 0 &&
                          deletedRoles.map((role) => (
                            <td
                              key={role.id}
                              role="presentation"
                              rowSpan={rows.length}
                              className="border-b border-border bg-surface-sunken bg-hatch"
                            />
                          ))}
                        <td role="presentation" className="border-b border-border" />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </>
        )}
        {showGridControls && (
          <ListActionBar
            hint={<ShortcutHint featured={grid.hintItems} shortcuts={grid.helpItems} />}
          >
            {!readOnly && (
              <Button
                id={addRoleId}
                variant="primary"
                size="sm"
                icon={ActionIcons.create}
                onClick={onAddRole}
              >
                ロールを追加
              </Button>
            )}
          </ListActionBar>
        )}
      </div>
      {region}
    </section>
  );
};

/** 行見出しの読み上げの名前。他の利用者のデータの行もエンドポイントを含める */
export const authzRowName = (row: AuthzRow<EndpointSummary>) =>
  authzRowLabel(`${row.endpoint.method} ${row.endpoint.path}`, row);

/**
 * 行見出しの中身。分割した行は、自分のデータの行にエンドポイントと対象を、他の利用者のデータの行に対象だけを出す。
 * 読み上げの名前は th の aria-label（authzRowName）で付ける
 */
export const AuthzRowHeading: React.FC<AuthzRow<EndpointSummary>> = ({
  endpoint,
  target,
  split,
}) => (
  <>
    {target === AuthzTarget.OWN && (
      <span className="block truncate font-mono text-xs text-text-primary">
        {endpoint.method} {endpoint.path}
      </span>
    )}
    {split && (
      <span className="block truncate text-xs text-text-secondary">
        {AUTHZ_TARGET_LABELS[target]}
      </span>
    )}
  </>
);

const ChoiceLine: React.FC<{ caption: string; choice: AuthzChoice<string>; muted: boolean }> = ({
  caption,
  choice,
  muted,
}) => {
  const tone = choice.toneClass ?? "text-text-primary";
  return (
    <span className="flex items-center gap-1">
      <span className="w-7 shrink-0 text-text-secondary">{caption}</span>
      <choice.icon
        className={`size-3.5 shrink-0 ${muted ? "text-text-muted" : tone}`}
        aria-hidden="true"
      />
      <span className={muted ? "text-text-secondary" : tone}>{choice.label}</span>
    </span>
  );
};

/** セルの中身。読み上げもこの文字（期待・結果・期待と結果が異なる・Findingあり）で行う */
export const AuthzCellMark: React.FC<{ cell: AuthzCell; hasFinding: boolean }> = ({
  cell,
  hasFinding,
}) => {
  const mismatch = isAuthzMismatch(cell);
  return (
    // 不一致の文は 2 列にまたがって下に置き、Findingあり は右上に置く。読み上げは不一致を先にする
    <span
      className={`grid grid-cols-[1fr_auto] items-start gap-x-1 gap-y-0.5 px-1.5 py-1 text-xs ${
        mismatch ? "bg-danger/15 outline-2 outline-danger -outline-offset-2" : ""
      }`}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <ChoiceLine
          caption="期待"
          choice={expectationChoice(cell.expected)}
          muted={cell.expected === null}
        />
        <ChoiceLine
          caption="結果"
          choice={actualChoice(cell.actual)}
          muted={cell.actual === "UNVERIFIED"}
        />
      </span>
      {mismatch && (
        <span className="col-span-2 flex items-center gap-1 font-semibold whitespace-nowrap text-danger-text">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          期待と結果が異なる
        </span>
      )}
      {hasFinding && (
        <span className="col-start-2 row-start-1 text-warning-text" title="Findingあり">
          <FileWarning className="size-4" aria-hidden="true" />
          <span className="sr-only">Findingあり</span>
        </span>
      )}
    </span>
  );
};

const choiceEntries = (caption: string, choices: readonly AuthzChoice<string>[]) => ({
  caption,
  entries: choices.map((choice) => ({
    key: choice.value,
    mark: <choice.icon className="size-3.5" />,
    label: choice.label,
    className: choice.toneClass,
  })),
});

export const AUTHZ_LEGEND: LegendGroup[] = [
  choiceEntries("期待", EXPECTATION_CHOICES),
  choiceEntries("結果", ACTUAL_CHOICES),
  {
    entries: [
      {
        key: "mismatch",
        mark: <TriangleAlert className="size-3.5" />,
        label: "期待と結果が異なる",
        className: "font-semibold text-danger-text",
      },
      {
        key: "finding",
        mark: <FileWarning className="size-3.5" />,
        label: "Findingあり",
        description: "発生箇所にこのセルを指定したFindingがある",
        className: "text-warning-text",
      },
    ],
  },
];

// 削除済みのロールの列を出しているときだけ、斜線の意味を凡例に加える
const DELETED_ROLE_LEGEND: LegendGroup = {
  entries: [
    {
      key: "deleted-role",
      mark: (
        <span className="size-3.5 rounded-sm border border-border bg-surface-sunken bg-hatch" />
      ),
      label: "削除済みのロール",
    },
  ],
};
const LEGEND_WITH_DELETED_ROLES: LegendGroup[] = [...AUTHZ_LEGEND, DELETED_ROLE_LEGEND];
