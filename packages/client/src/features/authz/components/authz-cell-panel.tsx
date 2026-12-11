import {
  AUTHZ_SPLIT_LINKED,
  AuthzActual,
  AuthzExpectation,
  AuthzTarget,
  authzCellKey,
  authzRoleLabel,
  displayedCellKey,
  endpointLabel,
  isAuthzMismatch,
} from "@riskarm/shared";
import { FileWarning, TriangleAlert } from "lucide-react";
import { parseAsStringLiteral } from "nuqs";
import type React from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { describeError } from "../../../shared/api/query-client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import { ErrorState } from "../../../shared/components/error-state";
import { TextAreaField } from "../../../shared/components/field";
import { StatusBadge } from "../../../shared/components/finding-content/status-badge";
import { SectionHeading } from "../../../shared/components/section-heading";
import { SegmentedControl } from "../../../shared/components/segmented-control";
import { SidePanel } from "../../../shared/components/side-panel";
import { Skeleton } from "../../../shared/components/skeleton";
import { errorBoxClass, insetFocusRingClass } from "../../../shared/components/styles";
import { Switch } from "../../../shared/components/switch";
import { domainPaths } from "../../../shared/domain-outlet";
import { useMountedRef } from "../../../shared/hooks/use-mounted-ref";
import { useUrlPanel } from "../../../shared/hooks/use-url-panel";
import type { AuthzCell, AuthzCellKey, AuthzLinkedFinding } from "../api";
import {
  emptyCell,
  useAuthzMatrixQuery,
  useAuthzTemplateIdQuery,
  useSplitEndpointMutation,
  useUpsertAuthzCellMutation,
} from "../use-authz";
import {
  ACTUAL_CHOICES,
  EXPECTATION_CHOICES,
  fromExpectationChoice,
  toExpectationChoice,
} from "./authz-values";

const CELL_PANEL_PARAMS = ["endpoint", "role"] as const;
const NO_SPLIT: number[] = [];
/** 自分のデータは URL に残さないので、分割する前のリンクもそのまま開ける */
const CELL_PANEL_OPTIONAL = { target: parseAsStringLiteral([AuthzTarget.OTHER]) };

/** 開いているセルを URL の `?endpoint=ID&role=ID`（他の利用者のデータは `&target=OTHER`）に持つ */
export function useAuthzCellPanel() {
  const { values, open, close } = useUrlPanel(CELL_PANEL_PARAMS, CELL_PANEL_OPTIONAL);
  const key: AuthzCellKey | null = values && {
    endpointId: values.endpoint,
    roleId: values.role,
    target: values.target ?? AuthzTarget.OWN,
  };
  return {
    key,
    open: useCallback(
      ({ endpointId, roleId, target }: AuthzCellKey, history?: "push" | "replace") =>
        open(
          {
            endpoint: endpointId,
            role: roleId,
            target: target === AuthzTarget.OTHER ? target : null,
          },
          history,
        ),
      [open],
    ),
    close,
  };
}

interface AuthzCellPanelProps {
  domainId: number;
  cellKey: AuthzCellKey;
  readOnly: boolean;
  /** 開いているセルの URL を置き換える（分割を解除したとき） */
  onOpen: (key: AuthzCellKey, history: "replace") => void;
  onClose: () => void;
}

/** 表の横で、1つのセルの期待・結果・メモを編集するパネル */
export const AuthzCellPanel: React.FC<AuthzCellPanelProps> = ({
  domainId,
  cellKey: requestedKey,
  readOnly,
  onOpen,
  onClose,
}) => {
  const query = useAuthzMatrixQuery(domainId);
  const role = query.data?.roles.find((r) => r.id === requestedKey.roleId);
  const endpoint = query.data?.endpoints.find((e) => e.id === requestedKey.endpointId);
  const splitEndpointIds = query.data?.splitEndpointIds ?? NO_SPLIT;
  const split = splitEndpointIds.includes(requestedKey.endpointId);
  // URL は書き換えず、表示と表の選択だけを自分のデータのセルにする（AuthzMatrix と同じ規則）
  const cellKey = displayedCellKey(requestedKey, splitEndpointIds);
  const key = authzCellKey(cellKey);
  const splitMutation = useSplitEndpointMutation(domainId);
  // mutate の onSuccess は送信した時点の値を参照し続けるので、開いているセルを別に持つ
  const latestKey = useRef(authzCellKey(requestedKey));
  latestKey.current = authzCellKey(requestedKey);
  const cell = query.data?.cells.find((c) => authzCellKey(c) === key) ?? emptyCell(cellKey);
  const linkedFindings = query.data?.findings.filter((f) => authzCellKey(f) === key) ?? [];
  // 他の利用者のデータに Finding が紐づいていると、分割を解除できない
  const otherLinked =
    query.data?.findings.some(
      (f) => f.endpointId === cellKey.endpointId && f.target === AuthzTarget.OTHER,
    ) ?? false;

  return (
    <SidePanel
      title={role ? authzRoleLabel({ name: role.name, target: cellKey.target }) : "認可"}
      onClose={onClose}
      // 閉じたら該当のセルへ戻す。ロールなどが消えていれば、表で Tab が入るセルへ戻す
      returnFocusTo={() =>
        document.querySelector<HTMLElement>(`[data-authz-cell="${key}"]`) ??
        document.querySelector<HTMLElement>('[role="grid"] [data-grid-cell][tabindex="0"]')
      }
    >
      {!query.data && query.error ? (
        <ErrorState
          title="認可マトリクスを取得できませんでした"
          error={query.error}
          fullPage={false}
          onRetry={() => query.refetch()}
        />
      ) : !query.data ? (
        <div aria-busy="true" className="flex flex-col gap-4">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : !role || !endpoint ? (
        // 削除されたロールやエンドポイント、別のドメインの id
        <ErrorState
          error={null}
          notFoundMessage="ロールまたはエンドポイントが見つかりません。"
          fullPage={false}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="font-mono text-sm break-all text-text-primary">
              {endpointLabel(endpoint)}
            </p>
            <Switch
              label="ID でデータを指定する"
              checked={split}
              disabled={readOnly || (split && otherLinked)}
              description={split && otherLinked ? AUTHZ_SPLIT_LINKED : undefined}
              onCheckedChange={(checked) => {
                // 自分のデータを表示している他の利用者のデータの URL は、分割すると表示が移るので先に合わせる
                if (key !== authzCellKey(requestedKey)) onOpen(cellKey, "replace");
                // 先に合わせた後は、URL も表示中のセルになる
                const toggledKey = key;
                splitMutation.mutate(
                  { endpointId: endpoint.id, split: checked },
                  {
                    // 解除できたら、URL と戻る操作の先を表示している自分のデータのセルにする。
                    // 送信中に別のセルを開いていたら、そのセルを開いたままにする。
                    // 呼び出しごとの onSuccess は、続けて切り替えると最後の呼び出しの分だけが呼ばれる
                    onSuccess: () => {
                      if (
                        !checked &&
                        requestedKey.target === AuthzTarget.OTHER &&
                        latestKey.current === toggledKey
                      ) {
                        onOpen({ ...requestedKey, target: AuthzTarget.OWN }, "replace");
                      }
                    },
                  },
                );
              }}
            />
          </div>
          <CellEditor
            // 別のセルへ切り替えたら、メモの入力を作り直す
            key={key}
            domainId={domainId}
            cell={cell}
            linkedFindings={linkedFindings}
            readOnly={readOnly}
          />
        </div>
      )}
    </SidePanel>
  );
};

const CellEditor: React.FC<{
  domainId: number;
  cell: AuthzCell;
  linkedFindings: readonly AuthzLinkedFinding[];
  readOnly: boolean;
}> = ({ domainId, cell, linkedFindings, readOnly }) => {
  const mutation = useUpsertAuthzCellMutation(domainId);
  const key = { endpointId: cell.endpointId, roleId: cell.roleId, target: cell.target };
  const mismatch = isAuthzMismatch(cell);
  // 紐づけた Finding があれば、作成の代わりにそれを開かせる
  const canCreate = mismatch && !readOnly && linkedFindings.length === 0;
  // 共有テンプレートは、拒否されるべき対象にアクセスできる事象だけを書いている
  const usesTemplate =
    canCreate && cell.expected === AuthzExpectation.DENY && cell.actual === AuthzActual.ALLOW;
  const template = useAuthzTemplateIdQuery(usesTemplate);
  const linkedHeadingId = useId();

  const findingPath = () => {
    const params = new URLSearchParams({
      endpointId: String(cell.endpointId),
      roleId: String(cell.roleId),
    });
    if (cell.target === AuthzTarget.OTHER) params.set("target", cell.target);
    if (usesTemplate && template.data != null) params.set("templateId", String(template.data));
    return domainPaths.findingAdd(domainId, params);
  };

  return (
    <>
      <SegmentedControl
        label="期待"
        options={EXPECTATION_CHOICES}
        value={toExpectationChoice(cell.expected)}
        disabled={readOnly}
        onChange={(choice) =>
          mutation.mutate({ key, patch: { expected: fromExpectationChoice(choice) } })
        }
      />
      <SegmentedControl
        label="結果"
        options={ACTUAL_CHOICES}
        value={cell.actual}
        disabled={readOnly}
        onChange={(actual) => mutation.mutate({ key, patch: { actual } })}
      />
      {mismatch && (
        <div className={`${errorBoxClass} flex flex-col gap-3`}>
          <p className="flex items-center gap-2 text-sm font-semibold text-danger-text">
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
            期待と結果が不一致です
          </p>
          {canCreate &&
            (usesTemplate && template.isLoading ? (
              // テンプレートを入れずに開かないよう、探し終わるまでリンクを出さない
              <Skeleton className="h-9 w-36" />
            ) : usesTemplate && template.data === undefined && template.isError ? (
              <>
                <ErrorState
                  title="認可不備のテンプレートを取得できませんでした"
                  error={template.error}
                  fullPage={false}
                  onRetry={() => template.refetch()}
                />
                <ButtonLink
                  to={findingPath()}
                  variant="secondary"
                  outline
                  icon={ActionIcons.create}
                  className="self-start"
                >
                  テンプレートなしでFindingを作成
                </ButtonLink>
              </>
            ) : (
              <ButtonLink to={findingPath()} icon={ActionIcons.create} className="self-start">
                Findingを作成
              </ButtonLink>
            ))}
        </div>
      )}
      {linkedFindings.length > 0 && (
        <section aria-labelledby={linkedHeadingId}>
          <SectionHeading
            id={linkedHeadingId}
            className="mb-2 flex items-center gap-1.5 text-sm font-medium text-text-primary"
          >
            <FileWarning className="size-4 text-warning-text" aria-hidden="true" />
            このセルの Finding
          </SectionHeading>
          <ul className="divide-y divide-border border border-border">
            {linkedFindings.map((finding) => (
              <li key={finding.findingId}>
                <Link
                  to={`/findings/${finding.findingId}`}
                  className={`group flex items-center justify-between gap-3 px-3 py-2 text-sm text-link hover:bg-row-hover hover:text-link-hover ${insetFocusRingClass}`}
                >
                  <span className="min-w-0 truncate group-hover:underline">{finding.title}</span>
                  <StatusBadge status={finding.status} className="text-xs" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <NoteField
        note={cell.note}
        readOnly={readOnly}
        onSave={(note) => mutation.mutateAsync({ key, patch: { note } })}
      />
    </>
  );
};

/**
 * メモは入力欄から離れたときに保存する。Esc やセルの切り替えで入力欄が消えるときは
 * blur が起きないことがあるので、消える時にも未保存の入力を保存する。
 * 失敗したら入力を残して欄の下に示し、次に離れたときに送り直す
 * （入力欄が消えた後の失敗は、MutationCache の通知だけで知らせる）
 */
const NoteField: React.FC<{
  note: string;
  readOnly: boolean;
  onSave: (note: string) => Promise<unknown>;
}> = ({ note, readOnly, onSave }) => {
  const [value, setValue] = useState(note);
  const [error, setError] = useState<string>();
  // 保存できた（または開いたときの）値と、送信中の値
  const saved = useRef(note);
  const sending = useRef<string | null>(null);
  const mounted = useMountedRef();
  const latest = useRef({ value, onSave });
  latest.current = { value, onSave };

  const save = useCallback(() => {
    const { value: current, onSave: send } = latest.current;
    // 最後に送った値（送信中でなければ保存済みの値）と同じなら送らない。
    // 保存済みの値へ戻したときは、未保存の入力が無いので失敗の表示を消す
    if (current === (sending.current ?? saved.current)) {
      if (sending.current === null && mounted.current) setError(undefined);
      return;
    }
    sending.current = current;
    send(current)
      .then(
        () => {
          saved.current = current;
          if (mounted.current) setError(undefined);
        },
        (reason: unknown) => {
          // 記録と通知は MutationCache が行う
          if (mounted.current) setError(`メモを保存できませんでした: ${describeError(reason)}`);
        },
      )
      .finally(() => {
        if (sending.current === current) sending.current = null;
      });
  }, [mounted]);

  useEffect(() => save, [save]);

  return (
    <TextAreaField
      label="メモ"
      rows={4}
      value={value}
      readOnly={readOnly}
      error={error}
      onChange={(event) => setValue(event.target.value)}
      onBlur={save}
    />
  );
};
