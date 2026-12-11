import {
  authzCellKey,
  authzRowKey,
  authzRows,
  type FindingTestItem,
  PerspectiveTarget,
  type TestItemListItem,
} from "@riskarm/shared";
import type { RowSelectionState } from "@tanstack/react-table";
import { Check, Link2 } from "lucide-react";
import type React from "react";
import { useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DeletedBadge } from "../../../shared/components/badge";
import { Button } from "../../../shared/components/button";
import {
  createDataColumnHelper,
  DataTable,
  missingOptionLabel,
  shortColumnClass,
  wideTruncatedColumnMeta,
} from "../../../shared/components/data-table";
import { EmptyState } from "../../../shared/components/empty-state";
import { ErrorState } from "../../../shared/components/error-state";
import { Legend } from "../../../shared/components/legend";
import {
  DialogCancelButton,
  DialogFooter,
  DialogHeader,
  dialogBodyClass,
  ModalDialog,
} from "../../../shared/components/modal-dialog";
import { SkeletonBlock } from "../../../shared/components/skeleton";
import { checkboxClass, fieldErrorClass, metaTermClass } from "../../../shared/components/styles";
import { TableScroll } from "../../../shared/components/table";
import { Tabs } from "../../../shared/components/tabs";
import { ResultLabel } from "../../../shared/components/test-status";
import { useLocalListParams } from "../../../shared/hooks/use-list-params";
import { animateChildren } from "../../../shared/utils/animate-children";
import {
  AUTHZ_LEGEND,
  AuthzCellMark,
  AuthzRowHeading,
  authzRowName,
} from "../../authz/components/authz-matrix";
import { emptyCell, useAuthzMatrixQuery } from "../../authz/use-authz";
import { useEndpointOptionsQuery } from "../../endpoints/use-endpoints";
import { useFlowsQuery } from "../../flows/use-flows";
import { usePerspectiveOptionsQuery } from "../../perspectives/use-perspectives";
import {
  ENDPOINT_PREFIX,
  FLOW_PREFIX,
  perspectiveColumnMeta,
  TargetCell,
  targetFilterOptions,
  targetIdOf,
  targetText,
} from "../../test-items/test-item-target";
import { useDomainTestItemsQuery } from "../../test-items/use-test-items";
import {
  type FindingLinks,
  type LinkChanges,
  linkedAuthzCells,
  selectTestItems,
  summarizeLinkChanges,
  toggleAuthzCell,
  toLinkedTestItem,
} from "../finding-links";

interface FindingLinksDialogProps {
  domainId: number;
  initial: FindingLinks;
  pending?: boolean;
  /** 紐づけられないと拒まれた診断項目の ID を返すと、その項目を削除済みとして示す */
  onApply: (links: FindingLinks) => Promise<readonly number[] | undefined>;
  onClose: () => void;
}

const DISCARD_QUESTION = "変更を破棄してもよろしいですか？";

const REJECTED_IN_DIALOG =
  "削除された診断項目は紐づけられません。診断項目のタブの「削除された診断項目」で外してください。";

/**
 * Finding に紐づける診断項目と認可のセルを選ぶダイアログ。選んだ結果を診断項目と発生箇所にして onApply に渡す。
 * 保存の仕方（フォームの値に入れるか、すぐ更新するか）は呼び出し側が決める
 */
export const FindingLinksDialog: React.FC<FindingLinksDialogProps> = ({
  domainId,
  initial,
  pending = false,
  onApply,
  onClose,
}) => {
  const titleId = useId();
  const discardQuestionId = useId();
  const [draft, setDraft] = useState(initial);
  // 外した後も「削除された診断項目」の欄に残し、選び直せるようにする
  const [rejectedItems, setRejectedItems] = useState<FindingTestItem[]>([]);
  const changes = summarizeLinkChanges(initial, draft);
  const changed = Object.values(changes).some((count) => count > 0);
  const deletedItems = [
    ...initial.testItems.filter((item) => item.deleted),
    ...rejectedItems.filter((item) => !initial.testItems.some((linked) => linked.id === item.id)),
  ];
  const rejectedLinked = draft.testItems.some((item) =>
    rejectedItems.some((rejected) => rejected.id === item.id),
  );
  // 変更があるときに閉じようとすると、ダイアログを重ねずにフッターで破棄してよいかを尋ねる
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const backRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // 押したボタンはフッターごと入れ替わるので、描画を済ませてから、確認を出したときは [戻る]、元のフッターに戻したときはキャンセルへフォーカスを移す
  const showDiscardConfirm = (confirming: boolean) => {
    flushSync(() => setConfirmingDiscard(confirming));
    (confirming ? backRef : cancelRef).current?.focus();
  };
  const requestClose = () => {
    if (confirmingDiscard) showDiscardConfirm(false);
    else if (changed) showDiscardConfirm(true);
    else onClose();
  };

  const handleApply = async () => {
    const sent = draft;
    const rejectedIds = await onApply(sent);
    if (!rejectedIds) return;
    const rejected = new Set(rejectedIds);
    const markDeleted = (item: FindingTestItem) =>
      rejected.has(item.id) ? { ...item, deleted: true } : item;
    // 前の適用で拒まれて外した項目も欄に残す
    setRejectedItems((current) => [
      ...current.filter((item) => !rejected.has(item.id)),
      ...sent.testItems.filter((item) => rejected.has(item.id)).map(markDeleted),
    ]);
    setDraft((current) => ({ ...current, testItems: current.testItems.map(markDeleted) }));
  };

  return (
    <ModalDialog
      aria-labelledby={titleId}
      size="xl"
      onDismiss={requestClose}
      preventDismiss={pending}
      // Esc は cancel を待たずにここで扱う。続けて押すとブラウザはダイアログを閉じ、ModalDialog が開き直すときに
      // フォーカスが先頭へ移るので、既定の動作を止める。中の一覧などが Esc を使ったとき（defaultPrevented）と
      // IME の変換中は何もしない。押し続けたときの繰り返しは、既定の動作だけ止めてフッターを入れ替えない
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        if (!pending && !event.repeat) requestClose();
      }}
      // タブを切り替えてもボタンが動かないよう高さを固定する
      className="flex h-[calc(100dvh-4rem)] flex-col"
    >
      <DialogHeader id={titleId} icon={Link2}>
        紐づけを編集
      </DialogHeader>
      {/* body の直下に置かれるので、節の文字の大きさを引き継がない */}
      <div className={`${dialogBodyClass} min-h-0 flex-1 text-sm`}>
        {rejectedLinked && (
          <p role="alert" className={fieldErrorClass}>
            {REJECTED_IN_DIALOG}
          </p>
        )}
        <Tabs
          label="紐づけの種類"
          className="min-h-0 flex-1"
          tabs={[
            {
              value: "tests",
              label: "診断項目",
              content: (
                <TestItemsTab
                  domainId={domainId}
                  draft={draft}
                  initial={initial}
                  deletedItems={deletedItems}
                  onChange={setDraft}
                />
              ),
            },
            {
              value: "authz",
              label: "認可",
              content: <AuthzTab domainId={domainId} draft={draft} onChange={setDraft} />,
            },
          ]}
        />
      </div>
      {confirmingDiscard ? (
        <DialogFooter
          start={
            <p id={discardQuestionId} role="alert" className="text-sm">
              {DISCARD_QUESTION}
            </p>
          }
        >
          <Button
            ref={backRef}
            variant="secondary"
            outline
            // alert の読み上げはフォーカスの移動で途切れることがあるので、移った先でも問いを読ませる
            aria-describedby={discardQuestionId}
            onClick={() => showDiscardConfirm(false)}
          >
            戻る
          </Button>
          <Button variant="danger" onClick={onClose}>
            破棄して閉じる
          </Button>
        </DialogFooter>
      ) : (
        <DialogFooter start={<ChangeSummary changes={changes} />}>
          <DialogCancelButton ref={cancelRef} onClick={requestClose} disabled={pending} />
          <Button
            variant="primary"
            icon={Check}
            pending={pending}
            disabledReason={changed ? undefined : "紐づけを変更していません"}
            onClick={handleApply}
          >
            適用
          </Button>
        </DialogFooter>
      )}
    </ModalDialog>
  );
};

const CHANGE_LABELS: [keyof LinkChanges, string][] = [
  ["addedLocations", "追加される発生箇所"],
  ["removedLocations", "外れる発生箇所"],
  ["addedTests", "紐づく診断項目"],
  ["removedTests", "外れる診断項目"],
  ["addedCells", "紐づく認可のセル"],
  ["removedCells", "外れる認可のセル"],
  ["addedFlows", "紐づく遷移フロー"],
  ["removedFlows", "外れる遷移フロー"],
];

/** 紐づけた診断項目の対象。エンドポイントは等幅で「METHOD path」、遷移フローは名前 */
export const TestItemTargetText: React.FC<{ item: FindingTestItem; className?: string }> = ({
  item,
  className = "",
}) =>
  item.target === PerspectiveTarget.ENDPOINT ? (
    <span className={`font-mono ${className}`}>
      {item.method} {item.path}
    </span>
  ) : (
    <span className={className}>{item.flowName}</span>
  );

const ChangeSummary: React.FC<{ changes: LinkChanges }> = ({ changes }) => {
  const items = CHANGE_LABELS.flatMap(([key, label]) => {
    const count = changes[key];
    return count ? [{ key, text: `${label} ${count}件` }] : [];
  });
  return (
    <ul
      ref={animateChildren}
      aria-label="変更の内容"
      className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-secondary"
    >
      {items.map((item) => (
        <li key={item.key}>{item.text}</li>
      ))}
    </ul>
  );
};

const testColumn = createDataColumnHelper<TestItemListItem>();
const TEST_COLUMNS = [
  testColumn.accessor((item) => item.perspective.title, {
    id: "perspective",
    header: "診断観点",
    meta: perspectiveColumnMeta,
    cell: ({ row }) => row.original.perspective.title,
  }),
  testColumn.accessor(targetText, {
    id: "endpoint",
    header: "対象",
    meta: wideTruncatedColumnMeta,
    cell: ({ row }) => <TargetCell item={row.original} />,
  }),
  testColumn.accessor("result", {
    header: "結果",
    meta: { className: shortColumnClass },
    cell: ({ row }) => <ResultLabel result={row.original.result} />,
  }),
];

const TEST_SORT_KEYS = new Set(["perspective", "endpoint", "result"]);

const testRowLabel = (item: TestItemListItem) => `${item.perspective.title} ${targetText(item)}`;

/**
 * ドメインの診断項目を検索して選ぶ表。紐づけた診断項目の行にチェックが付く。
 * 表には削除された診断項目が出ないので、削除済みの項目（開いた時点で紐づいていたものと、適用で拒まれたもの）は
 * 表の上に並べ、外したり選び直したりできるようにする
 */
const TestItemsTab: React.FC<{
  domainId: number;
  draft: FindingLinks;
  /** ダイアログを開いた時点の紐づけ */
  initial: FindingLinks;
  deletedItems: readonly FindingTestItem[];
  onChange: (links: FindingLinks) => void;
}> = ({ domainId, draft, initial, deletedItems, onChange }) => {
  const local = useLocalListParams();
  const list = useMemo(
    () => ({
      ...local,
      // サーバーは並び順の指定を必須にしている。既定は診断項目のタブと同じエンドポイント順
      params: {
        ...local.params,
        sort: TEST_SORT_KEYS.has(local.params.sort) ? local.params.sort : "endpoint",
      },
    }),
    [local],
  );
  const [perspective, setPerspective] = useState("");
  /** 対象の検索欄の値。エンドポイントと遷移フローの ID が重ならないよう種類を前に付ける */
  const [target, setTarget] = useState("");
  const endpointId = targetIdOf(target, ENDPOINT_PREFIX);
  const flowId = targetIdOf(target, FLOW_PREFIX);
  const query = useDomainTestItemsQuery(domainId, list.params, {
    ...(perspective && { perspectiveId: Number(perspective) }),
    ...(endpointId !== null && { endpointId }),
    ...(flowId !== null && { flowId }),
  });
  const perspectiveOptions = usePerspectiveOptionsQuery(domainId);
  const endpointOptions = useEndpointOptionsQuery(domainId);
  const flowOptions = useFlowsQuery(domainId);
  const items = query.data?.items ?? [];
  const rowSelection: RowSelectionState = Object.fromEntries(
    draft.testItems.map((item) => [String(item.id), true]),
  );
  const toOptions = (options: { id: number; label: string }[] | undefined) =>
    (options ?? []).map((option) => ({ value: String(option.id), label: option.label }));

  const selectedIds = new Set(draft.testItems.map((item) => item.id));

  return (
    // チェックボックスのフォーカスの枠がコンテナの端で切れないよう、中身の位置を変えずに横に余白を取る
    <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-1">
      {deletedItems.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className={`${metaTermClass} mb-1`}>削除された診断項目</legend>
          {deletedItems.map((item) => (
            <label
              key={item.id}
              className="flex cursor-pointer items-center gap-2 text-text-secondary"
            >
              <input
                type="checkbox"
                className={checkboxClass}
                checked={selectedIds.has(item.id)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? selectTestItems(draft, [item], [], initial)
                      : selectTestItems(draft, [], [item], initial),
                  )
                }
              />
              <span className="break-all">
                {item.perspective.title} <TestItemTargetText item={item} className="text-xs" />
              </span>
              <DeletedBadge />
            </label>
          ))}
        </fieldset>
      )}
      <DataTable
        label="診断項目"
        columns={TEST_COLUMNS}
        query={query}
        list={list}
        getRowId={(item) => String(item.id)}
        emptyMessage="診断項目はまだありません。"
        errorTitle="診断項目を取得できませんでした"
        rowSelection={rowSelection}
        getRowLabel={testRowLabel}
        onRowSelectionChange={(next) =>
          onChange(
            selectTestItems(
              draft,
              items.filter((item) => next[item.id] && !rowSelection[item.id]).map(toLinkedTestItem),
              items.filter((item) => rowSelection[item.id] && !next[item.id]).map(toLinkedTestItem),
              initial,
            ),
          )
        }
        columnFilters={{
          perspective: {
            kind: "select",
            label: "診断観点",
            options: toOptions(perspectiveOptions.data),
            missingLabel: missingOptionLabel("診断観点", perspectiveOptions),
            value: perspective,
            onChange: (value) => {
              setPerspective(value);
              local.setPage(1);
            },
          },
          endpoint: {
            kind: "select",
            label: "対象",
            options: targetFilterOptions(endpointOptions.data, flowOptions.data),
            missingLabel: missingOptionLabel("対象", {
              data: endpointOptions.data && flowOptions.data,
              isError: endpointOptions.isError || flowOptions.isError,
            }),
            value: target,
            onChange: (value) => {
              setTarget(value);
              local.setPage(1);
            },
          },
        }}
      />
    </div>
  );
};

/** エンドポイント × ロールの認可マトリクス。セルを選ぶとロール付きの発生箇所になる。期待と結果は見るだけ */
const AuthzTab: React.FC<{
  domainId: number;
  draft: FindingLinks;
  onChange: (links: FindingLinks) => void;
}> = ({ domainId, draft, onChange }) => {
  const query = useAuthzMatrixQuery(domainId);
  const data = query.data;
  const selected = new Set(linkedAuthzCells(draft.locations).map(authzCellKey));
  const cellByKey = useMemo(
    () => new Map((data?.cells ?? []).map((cell) => [authzCellKey(cell), cell])),
    [data?.cells],
  );
  const findingKeys = useMemo(
    () => new Set((data?.findings ?? []).map(authzCellKey)),
    [data?.findings],
  );

  if (!data) {
    return query.error ? (
      <ErrorState
        title="認可マトリクスを取得できませんでした"
        error={query.error}
        fullPage={false}
        onRetry={() => query.refetch()}
      />
    ) : (
      <SkeletonBlock rowClassName="h-10 w-full" />
    );
  }
  if (data.endpoints.length === 0 || data.roles.length === 0) {
    return (
      <EmptyState
        message={
          data.endpoints.length === 0
            ? "エンドポイントはまだありません。"
            : "ロールはまだありません。"
        }
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Legend groups={AUTHZ_LEGEND} />
      <TableScroll className="min-h-0 flex-1 overflow-auto border border-border">
        <table aria-label="認可マトリクス" className="border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky top-0 left-0 z-20 w-64 min-w-64 max-w-64 border-r border-b border-border bg-surface-raised px-3 py-2 text-left font-medium text-text-secondary"
              >
                エンドポイント
              </th>
              {data.roles.map((role) => (
                <th
                  key={role.id}
                  scope="col"
                  className="sticky top-0 z-10 w-44 min-w-44 max-w-44 border-b border-border bg-surface-raised px-2 py-2 text-left font-medium text-text-primary"
                >
                  <span className="block truncate" title={role.name}>
                    {role.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {authzRows(data.endpoints, data.splitEndpointIds).map((row) => (
              <tr key={authzRowKey(row)}>
                <th
                  scope="row"
                  aria-label={authzRowName(row)}
                  className="sticky left-0 z-10 w-64 min-w-64 max-w-64 border-r border-b border-border bg-surface-raised px-3 py-1 text-left font-normal"
                >
                  <AuthzRowHeading {...row} />
                </th>
                {data.roles.map((role) => {
                  const key = { endpointId: row.endpoint.id, roleId: role.id, target: row.target };
                  return (
                    <td key={role.id} className="border-b border-border p-1">
                      <label className="flex cursor-pointer items-start gap-1 p-1 hover:bg-row-hover">
                        <input
                          type="checkbox"
                          className={`${checkboxClass} mt-1 shrink-0`}
                          aria-label={`${authzRowName(row)} × ${role.name}`}
                          checked={selected.has(authzCellKey(key))}
                          onChange={() => onChange(toggleAuthzCell(draft, key))}
                        />
                        <span className="min-w-0 flex-1">
                          <AuthzCellMark
                            cell={cellByKey.get(authzCellKey(key)) ?? emptyCell(key)}
                            hasFinding={findingKeys.has(authzCellKey(key))}
                          />
                        </span>
                      </label>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
};
