import {
  appliesToMethod,
  endpointOptionLabel,
  MAX_EXPAND_PAIRS,
  PERSPECTIVE_TARGET_LABELS,
  PerspectiveTarget,
  type TestItemExpandResponse,
  type TestItemSkipReason,
  type TestMatrixResponse,
} from "@riskarm/shared";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, ButtonLink } from "../../../shared/components/button";
import { CategoryPanesSkeleton } from "../../../shared/components/category-panes";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { EmptyState } from "../../../shared/components/empty-state";
import { ErrorState } from "../../../shared/components/error-state";
import { TextField } from "../../../shared/components/field";
import {
  DialogFooter,
  DialogHeader,
  dialogBodyClass,
  ModalDialog,
} from "../../../shared/components/modal-dialog";
import { Skeleton } from "../../../shared/components/skeleton";
import { radioClass } from "../../../shared/components/styles";
import { Tabs } from "../../../shared/components/tabs";
import { setSelected } from "../../../shared/components/tri-state-checkbox";
import { domainPaths } from "../../../shared/domain-outlet";
import { DomainAttributesNote } from "../../attributes/components/attribute-fields";
import { useDomainQuery } from "../../domains/use-domains";
import {
  useCreatePerspectiveMutation,
  usePerspectiveOptionsQuery,
} from "../../perspectives/use-perspectives";
import { useExpandTestItemsMutation, useTestMatrixQuery } from "../use-test-items";
import { PerspectivePicker } from "./perspective-picker";
import { PickerFieldset, type PickerItem, PickerItemRow } from "./picker-item-row";

const SKIP_REASON_LABELS: Record<TestItemSkipReason, string> = {
  exists: "作成済み",
  deleted: "削除済み",
  method: "対象メソッド外",
};

interface TestExpandDialogProps {
  domainId: number;
  domainUrl: string;
  /** 該当する診断観点を先に出すためのドメインの属性。ドメインの取り直しで変わる */
  domainAttributeIds: readonly number[];
  onClose: () => void;
}

/**
 * 選んだエンドポイントか遷移フロー × 診断観点の診断項目をまとめて作る。
 * 対象はタブで切り替え、診断観点は対象と同じ種類のものだけを選べる。
 * 作成済みの組み合わせと、診断観点の対象メソッドに合わない組み合わせは作らず、内訳を示す
 */
export const TestExpandDialog: React.FC<TestExpandDialogProps> = ({
  domainId,
  domainUrl,
  domainAttributeIds,
  onClose,
}) => {
  const titleId = useId();
  const endpointSearchId = useId();
  const flowSearchId = useId();
  // 有効なエンドポイント（メソッド付き）・遷移フローと作成済みの組み合わせを1回の取得で得る
  const matrix = useTestMatrixQuery(domainId);
  const endpointPerspectives = usePerspectiveOptionsQuery(domainId, PerspectiveTarget.ENDPOINT);
  const flowPerspectives = usePerspectiveOptionsQuery(domainId, PerspectiveTarget.FLOW);
  const expand = useExpandTestItemsMutation(domainId);
  const createPerspective = useCreatePerspectiveMutation();
  const [target, setTarget] = useState<PerspectiveTarget>(PerspectiveTarget.ENDPOINT);
  const [endpointSelection, setEndpointSelection] = useState<ReadonlySet<number>>(new Set());
  const [flowSelection, setFlowSelection] = useState<ReadonlySet<number>>(new Set());
  const [perspectiveSelection, setPerspectiveSelection] = useState<ReadonlySet<number>>(new Set());
  const [result, setResult] = useState<TestItemExpandResponse | null>(null);
  const [createdPerspectiveId, setCreatedPerspectiveId] = useState<number | null>(null);
  // 「ドメインを編集」は新しいタブで開くので、戻ったときにドメインを取り直す。
  // 結果は呼び出し側が同じクエリから domainAttributeIds として渡す
  useDomainQuery(domainId, { refetchOnWindowFocus: true });
  const busy = expand.isPending || createPerspective.isPending;

  const isFlow = target === PerspectiveTarget.FLOW;
  const noun = PERSPECTIVE_TARGET_LABELS[target];
  const perspectives = isFlow ? flowPerspectives : endpointPerspectives;
  // 取り直しで消えた（削除された）ものは選択に残っていても数えず、送らない
  const targets = isFlow
    ? (matrix.data?.flows ?? []).filter((flow) => flowSelection.has(flow.id))
    : (matrix.data?.endpoints ?? []).filter((endpoint) => endpointSelection.has(endpoint.id));
  const methodOf = new Map(
    isFlow ? [] : (matrix.data?.endpoints ?? []).map((endpoint) => [endpoint.id, endpoint.method]),
  );
  const selectedPerspectives = (perspectives.data ?? []).filter((p) =>
    perspectiveSelection.has(p.id),
  );
  const existing = new Set(
    ((isFlow ? matrix.data?.flowCells : matrix.data?.cells) ?? []).map(
      (cell) => `${cell[1]}:${cell[2]}`,
    ),
  );
  const counts = { create: 0, exists: 0, method: 0 };
  for (const { id } of targets) {
    const method = methodOf.get(id);
    for (const perspective of selectedPerspectives) {
      if (method !== undefined && !appliesToMethod(perspective.appliesToMethods, method)) {
        counts.method++;
      } else if (existing.has(`${id}:${perspective.id}`)) counts.exists++;
      else counts.create++;
    }
  }
  const pairCount = targets.length * selectedPerspectives.length;
  const blockedReason =
    pairCount === 0
      ? `${noun}と診断観点を選んでください`
      : pairCount > MAX_EXPAND_PAIRS
        ? `組み合わせは${MAX_EXPAND_PAIRS}件までです。${noun}か診断観点を分けて作成してください`
        : counts.create === 0
          ? "作成する組み合わせがありません"
          : undefined;

  const submit = async () => {
    if (busy || blockedReason !== undefined) return;
    const targetIds = targets.map(({ id }) => id);
    try {
      setResult(
        await expand.mutateAsync({
          ...(isFlow ? { flowIds: targetIds } : { endpointIds: targetIds }),
          perspectiveIds: selectedPerspectives.map((perspective) => perspective.id),
        }),
      );
    } catch {
      // 通知と記録は MutationCache が行う。選んだ後に削除されたものがあれば、取り直して選択から外す
      matrix.refetch();
      perspectives.refetch();
    }
  };

  // 開いた後にエンドポイントの読み込みが終わったときも、開いた直後のフォーカスのままなら検索欄へ移す
  const endpointsLoaded = matrix.data !== undefined;
  const focusAtOpen = useRef<Element | null>(null);
  useEffect(() => {
    if (!endpointsLoaded) {
      focusAtOpen.current = document.activeElement;
      return;
    }
    if (focusAtOpen.current !== null && document.activeElement === focusAtOpen.current) {
      document.getElementById(endpointSearchId)?.focus();
    }
    focusAtOpen.current = null;
  }, [endpointsLoaded, endpointSearchId]);

  const loadError = (!matrix.data && matrix.error) || (!perspectives.data && perspectives.error);
  const canPick = !loadError && matrix.data !== undefined && perspectives.data !== undefined;
  const resultId = useId();

  /** 対象の一覧と、その対象に使える診断観点の一覧の2つの列 */
  const columns = (
    kind: PerspectiveTarget,
    picker: (data: TestMatrixResponse) => React.ReactNode,
  ) => {
    const options = kind === PerspectiveTarget.FLOW ? flowPerspectives : endpointPerspectives;
    return (
      <div className="flex min-h-0 flex-1 gap-6">
        <div className="flex min-h-0 w-1/3 min-w-0 flex-none flex-col">
          {!matrix.data ? (
            <PickerSkeleton>
              <div className="flex min-h-0 flex-1 flex-col gap-3 border border-border p-3">
                {["w-3/4", "w-1/2", "w-2/3", "w-3/5"].map((width) => (
                  <Skeleton key={width} className={`h-4 ${width}`} />
                ))}
              </div>
            </PickerSkeleton>
          ) : (
            <DisabledFieldset disabled={busy}>{picker(matrix.data)}</DisabledFieldset>
          )}
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!options.data ? (
            <PickerSkeleton>
              <CategoryPanesSkeleton />
            </PickerSkeleton>
          ) : (
            <DisabledFieldset disabled={busy}>
              {options.data.length === 0 ? (
                <EmptyState message="診断観点はまだありません。" />
              ) : (
                <PerspectivePicker
                  items={options.data.map((perspective) => ({
                    ...perspective,
                    detail: perspective.appliesToMethods.join(", "),
                  }))}
                  domainAttributeIds={domainAttributeIds}
                  selected={perspectiveSelection}
                  onChange={setPerspectiveSelection}
                  revealId={createdPerspectiveId}
                />
              )}
            </DisabledFieldset>
          )}
        </div>
      </div>
    );
  };

  return (
    <ModalDialog
      aria-labelledby={titleId}
      size="xl"
      onDismiss={onClose}
      preventDismiss={busy}
      initialFocus={() => document.getElementById(endpointSearchId)}
    >
      {/* 見出しと下のボタンは固定し、一覧だけを残りの高さでスクロールする。
          読み込み中と選んでいる間は高さを固定し、取得の完了や検索、分類の切り替えで下のボタンが動かないようにする */}
      <div
        className={`flex flex-col ${!result && !loadError ? "h-[calc(100dvh-4rem)]" : "max-h-[calc(100dvh-4rem)]"}`}
      >
        <DialogHeader id={titleId} icon={ActionIcons.create}>
          診断項目の作成
        </DialogHeader>

        {result ? (
          <div className={dialogBodyClass}>
            <ExpandResult id={resultId} result={result} />
          </div>
        ) : loadError ? (
          <div className={dialogBodyClass}>
            <ErrorState
              title={`${noun}と診断観点を取得できませんでした`}
              error={loadError}
              fullPage={false}
              onRetry={() => {
                if (matrix.error) matrix.refetch();
                if (perspectives.error) perspectives.refetch();
              }}
            />
          </div>
        ) : (
          <div className={`${dialogBodyClass} min-h-0 flex-1`}>
            {/* 診断観点の並びを決めるドメインの属性と、診断観点をその場で作る欄を、対象のタブの上に置く */}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <DomainAttributesNote domainId={domainId} attributeIds={domainAttributeIds} />
              <NewPerspectiveForm
                domainId={domainId}
                target={target}
                disabled={expand.isPending}
                blockedReason={canPick ? undefined : "読み込みが終わると作成できます"}
                mutation={createPerspective}
                onCreated={(id) => {
                  setPerspectiveSelection((prev) => new Set(prev).add(id));
                  setCreatedPerspectiveId(id);
                }}
              />
            </div>
            <Tabs
              label="対象"
              className="min-h-0 flex-1"
              value={target}
              onValueChange={(value) => setTarget(value as PerspectiveTarget)}
              tabs={[
                {
                  value: PerspectiveTarget.ENDPOINT,
                  label: PERSPECTIVE_TARGET_LABELS.ENDPOINT,
                  content: columns(PerspectiveTarget.ENDPOINT, (data) =>
                    data.endpoints.length === 0 ? (
                      <EmptyState
                        message="エンドポイントはまだありません。"
                        action={
                          <ButtonLink
                            to={domainPaths.endpointImport(domainId)}
                            variant="secondary"
                            size="sm"
                            outline
                            icon={ActionIcons.import}
                          >
                            エンドポイントをインポート
                          </ButtonLink>
                        }
                      />
                    ) : (
                      <CheckboxPicker
                        legend="エンドポイント"
                        searchId={endpointSearchId}
                        items={data.endpoints.map((endpoint) => ({
                          id: endpoint.id,
                          label: endpointOptionLabel(endpoint, domainUrl),
                        }))}
                        selected={endpointSelection}
                        onChange={setEndpointSelection}
                      />
                    ),
                  ),
                },
                {
                  value: PerspectiveTarget.FLOW,
                  label: PERSPECTIVE_TARGET_LABELS.FLOW,
                  content: columns(PerspectiveTarget.FLOW, (data) =>
                    data.flows.length === 0 ? (
                      <EmptyState
                        message="遷移フローはまだありません。"
                        action={
                          <ButtonLink
                            to={`${domainPaths.flows(domainId)}?flow=new`}
                            variant="secondary"
                            size="sm"
                            outline
                            icon={ActionIcons.create}
                          >
                            遷移フローを追加
                          </ButtonLink>
                        }
                      />
                    ) : (
                      <CheckboxPicker
                        legend="遷移フロー"
                        searchId={flowSearchId}
                        items={data.flows.map((flow) => ({ id: flow.id, label: flow.name }))}
                        selected={flowSelection}
                        onChange={setFlowSelection}
                      />
                    ),
                  ),
                },
              ]}
            />
          </div>
        )}

        <DialogFooter
          start={
            !result &&
            !loadError && (
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-secondary">
                <li className="font-medium text-text-primary">作成 {counts.create}件</li>
                <li>作成済み {counts.exists}件</li>
                {!isFlow && <li>対象メソッド外 {counts.method}件</li>}
              </ul>
            )
          }
        >
          {result ? (
            // 結果を表示したら、作成ボタンが消えるので閉じるボタンへフォーカスを移す
            // 結果はボタンの説明として読み上げる
            <Button variant="primary" autoFocus aria-describedby={resultId} onClick={onClose}>
              閉じる
            </Button>
          ) : (
            <>
              <Button variant="secondary" outline disabled={busy} onClick={onClose}>
                キャンセル
              </Button>
              {!loadError && (
                <Button
                  variant="primary"
                  icon={ActionIcons.create}
                  pending={busy}
                  disabledReason={
                    busy ? undefined : canPick ? blockedReason : "読み込みが終わると作成できます"
                  }
                  onClick={submit}
                >
                  {counts.create}件を作成
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </div>
    </ModalDialog>
  );
};

/** 読み込み中の列。見出し・検索欄・すべての選択の行を PickerFieldset と同じ高さで出す */
const PickerSkeleton: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col gap-2">
    <Skeleton className="mb-2 h-5 w-24" />
    <Skeleton className="h-8 w-full" />
    <div className="flex h-8 items-center">
      <Skeleton className="h-4 w-32" />
    </div>
    {children}
  </div>
);

const ExpandResult: React.FC<{ id: string; result: TestItemExpandResponse }> = ({ id, result }) => {
  const skipped = (Object.keys(SKIP_REASON_LABELS) as TestItemSkipReason[])
    .map((reason) => ({
      reason,
      count: result.skipped.filter((pair) => pair.reason === reason).length,
    }))
    .filter(({ count }) => count > 0);
  return (
    <div id={id} className="flex flex-col gap-2 text-sm">
      <p className="font-medium text-text-primary">
        {result.created.length > 0
          ? `${result.created.length}件を作成しました。`
          : "作成した診断項目はありません。"}
      </p>
      {skipped.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-text-secondary">
          {skipped.map(({ reason, count }) => (
            <li key={reason}>{`${SKIP_REASON_LABELS[reason]} ${count}件`}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

interface CheckboxPickerProps {
  legend: string;
  searchId?: string;
  items: PickerItem[];
  selected: ReadonlySet<number>;
  onChange: (next: ReadonlySet<number>) => void;
}

/** 検索しながら複数選ぶチェックボックスの一覧。「すべて」は表示中の項目を選択・解除する */
const CheckboxPicker: React.FC<CheckboxPickerProps> = ({
  legend,
  searchId,
  items,
  selected,
  onChange,
}) => {
  const [search, setSearch] = useState("");
  const keyword = search.trim().toLowerCase();
  const visible = keyword
    ? items.filter((item) => `${item.label} ${item.detail ?? ""}`.toLowerCase().includes(keyword))
    : items;
  const visibleIds = visible.map((item) => item.id);
  const selectedVisible = visibleIds.filter((id) => selected.has(id)).length;
  const selectedCount = items.filter((item) => selected.has(item.id)).length;

  return (
    <PickerFieldset
      legend={legend}
      searchId={searchId}
      search={search}
      onSearchChange={setSearch}
      selectAll={{
        selectedCount: selectedVisible,
        total: visible.length,
        onSelectAll: (select) => onChange(setSelected(selected, visibleIds, select)),
      }}
      selectedCount={selectedCount}
      total={items.length}
    >
      <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto border border-border p-1">
        {visible.map((item) => (
          <PickerItemRow
            key={item.id}
            item={item}
            checked={selected.has(item.id)}
            onToggle={() => onChange(setSelected(selected, [item.id], !selected.has(item.id)))}
          />
        ))}
        {visible.length === 0 && (
          <li className="px-1 py-1 text-sm text-text-secondary">一致する{legend}はありません。</li>
        )}
      </ul>
    </PickerFieldset>
  );
};

interface NewPerspectiveFormProps {
  domainId: number;
  /** 作る診断観点の対象。開いているタブのもの */
  target: PerspectiveTarget;
  /** 作成の送信中など、ほかの操作のために止めるとき */
  disabled: boolean;
  /** 作成のボタンを押せない理由（読み込み中など） */
  blockedReason?: string;
  mutation: ReturnType<typeof useCreatePerspectiveMutation>;
  onCreated: (id: number) => void;
}

const SCOPE_OPTIONS = [
  { value: "domain", label: "このドメイン" },
  { value: "global", label: "すべてのドメイン" },
] as const;

/**
 * その場で診断観点を作る最小のフォーム。説明などは診断観点の画面で後から入力する。
 * スコープの既定はこのドメインだけで使えるドメイン固有
 */
const NewPerspectiveForm: React.FC<NewPerspectiveFormProps> = ({
  domainId,
  target,
  disabled,
  blockedReason,
  mutation,
  onCreated,
}) => {
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState<(typeof SCOPE_OPTIONS)[number]["value"]>("domain");
  const scopeName = useId();
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        try {
          const created = await mutation.mutateAsync({
            title: title.trim(),
            target,
            category: "",
            description: "",
            procedure: "",
            remediation: "",
            references: [],
            appliesToMethods: [],
            attributeIds: [],
            defaultTemplateId: null,
            sortOrder: 0,
            domainId: scope === "domain" ? domainId : null,
          });
          onCreated(created.id);
          setTitle("");
        } catch {
          // 通知と記録は MutationCache が行う。入力は残してやり直せるようにする
        }
      }}
    >
      <DisabledFieldset disabled={disabled || mutation.isPending}>
        <TextField
          compact
          className="flex-1"
          inputClassName="w-64"
          label="新しい診断観点"
          maxLength={255}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        {/* 題名の欄と同じ1行に収まるよう、legend を左に置く */}
        <fieldset>
          <legend className="float-left mr-3 text-sm font-medium text-text-primary">
            スコープ
          </legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {SCOPE_OPTIONS.map((option) => (
              <label
                key={option.value}
                className="inline-flex cursor-pointer items-center gap-2 text-sm text-text-primary"
              >
                <input
                  type="radio"
                  name={scopeName}
                  value={option.value}
                  checked={scope === option.value}
                  onChange={() => setScope(option.value)}
                  className={radioClass}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
      </DisabledFieldset>
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        outline
        icon={ActionIcons.create}
        pending={mutation.isPending}
        disabled={disabled}
        // 空の送信は作成のボタンで止める。Enter による送信もこのボタンのクリックを経る
        disabledReason={
          blockedReason ?? (title.trim() ? undefined : "診断観点の題名を入力すると作成できます")
        }
      >
        診断観点を作成
      </Button>
    </form>
  );
};
