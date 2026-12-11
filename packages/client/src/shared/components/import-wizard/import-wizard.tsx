import type { SortOrder } from "@riskarm/shared";
import type { UseMutationResult } from "@tanstack/react-query";
import type { RowSelectionState } from "@tanstack/react-table";
import { CircleAlert, CircleCheck, Copy, ListChecks, ListRestart } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLeaveConfirm } from "../../hooks/use-leave-confirm";
import { localPage, useLocalListParams } from "../../hooks/use-list-params";
import { ActionIcons } from "../action-icons";
import { Button } from "../button";
import { useConfirm } from "../confirm-dialog";
import { createDataColumnHelper, type DataColumn, DataTable } from "../data-table";
import { SelectField } from "../field";
import { SectionHeading } from "../section-heading";
import { SegmentedControl } from "../segmented-control";
import { compactFieldClass, fieldErrorClass, sectionTitleClass } from "../styles";
import {
  classifyRows,
  type PreviewRow,
  ROW_ERROR_KEY,
  type RowStatus,
  type RowValidation,
  sortPreviewIds,
} from "./import-preview";
import { ImportSource, type ImportSourceValue } from "./import-source";
import type {
  ExcludedCount,
  ImportColumn,
  ImportFormat,
  ImportResult,
  MappedColumns,
} from "./types";

export interface ImportWizardProps<TDraft extends object, TValue> {
  formats: readonly ImportFormat<TDraft>[];
  columns: readonly ImportColumn<TDraft>[];
  validate: (draft: TDraft) => RowValidation<TValue>;
  /** 重複判定のキー。どれか1つでも既存や前の行と重なれば重複とする */
  getKeys: (value: TValue) => string[];
  existingKeys: ReadonlySet<string>;
  /** 登録済みと重複する行も選んで登録できるか（DB が重複を受け付けないなら false） */
  allowDuplicates: boolean;
  /** 一度に登録できる行数。省略すると行数では制限しない（本文の大きさで制限する API など） */
  maxRows?: number;
  importMutation: UseMutationResult<ImportResult, Error, TValue[]>;
  /** 完了後の画面に置く移動先（一覧へのリンクなど） */
  doneActions: React.ReactNode;
  /** 選択のチェックボックスの名前に添える行の要約（名前、メソッドとパスなど） */
  rowLabel?: (draft: TDraft) => string;
}

type Filter = "all" | "new" | "duplicate" | "error";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "すべて" },
  { id: "new", label: "新規" },
  { id: "duplicate", label: "重複" },
  { id: "error", label: "エラー" },
];

const matchesFilter = (status: RowStatus, filter: Filter) =>
  filter === "all" ||
  (filter === "duplicate"
    ? status === "existing" || status === "duplicateInFile"
    : status === filter);

const STATUS_DISPLAY: Record<RowStatus, { label: string; icon: typeof Copy; className: string }> = {
  new: { label: "新規", icon: CircleCheck, className: "text-success-text" },
  existing: { label: "登録済みと重複", icon: Copy, className: "text-warning-text" },
  duplicateInFile: { label: "データ内で重複", icon: Copy, className: "text-warning-text" },
  error: { label: "エラー", icon: CircleAlert, className: "text-danger-text" },
};

/** 次の描画まで待つ。読み込み中の表示を出してから重い処理を始めるために使う */
const nextPaint = () =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });

const formatExcluded = (excluded: readonly ExcludedCount[]) =>
  excluded.map(({ reason, count }) => `${reason} ${count}件`).join("、");

const initialSelection = (rows: PreviewRow<unknown, unknown>[]): RowSelectionState =>
  Object.fromEntries(rows.filter((row) => row.status === "new").map((row) => [row.id, true]));

/**
 * インポートのウィザード。入力（ファイル・貼り付け、形式の自動判定）→ プレビュー（行の編集、
 * 新規・重複・エラーの判定と状態の切り替え、選択）→ 登録 → 結果、の順に進む。
 * 新規の行だけを既定で選び、エラーの行は選べない（直すと選べる）。
 */
export function ImportWizard<TDraft extends object, TValue>({
  formats,
  columns,
  validate,
  getKeys,
  existingKeys,
  allowDuplicates,
  maxRows,
  importMutation,
  doneActions,
  rowLabel,
}: ImportWizardProps<TDraft, TValue>): React.ReactElement {
  const [source, setSource] = useState<ImportSourceValue>({
    text: "",
    fileName: null,
    formatId: null,
  });
  const [parseState, setParseState] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });
  const [drafts, setDrafts] = useState<TDraft[] | null>(null);
  const [mapped, setMapped] = useState<MappedColumns<TDraft> | null>(null);
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [filter, setFilter] = useState<Filter>("all");
  // 状態の切り替え・並べ替えをした時点の行の順。編集で状態や値が変わっても、入力中の行が消えたり動いたりしない。
  // null はファイルの順のすべての行
  const [visibleIds, setVisibleIds] = useState<readonly string[] | null>(null);
  const [edited, setEdited] = useState(false);
  // 読み取りの段階で形式が除外した項目。プレビューの行には現れないので件数だけを示す
  const [excluded, setExcluded] = useState<ExcludedCount[]>([]);
  const [result, setResult] = useState<
    (ImportResult & { unselected: number; submittedIds: ReadonlySet<string> }) | null
  >(null);
  const list = useLocalListParams();
  const confirm = useConfirm();
  const resultTitleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // 登録ボタンが結果に置き換わるので、フォーカスを結果の見出しへ移す
    if (result) resultTitleRef.current?.focus();
  }, [result]);

  // 編集した行だけを検証し直す（行は編集のたびに新しいオブジェクトになる）。
  // validate が変わる（ドメインの URL が読み込まれたなど）と結果も変わるので、キャッシュごと作り直す
  const cachedValidate = useMemo(() => {
    const cache = new WeakMap<TDraft, RowValidation<TValue>>();
    return (draft: TDraft) => {
      const cached = cache.get(draft);
      if (cached) return cached;
      const validation = validate(draft);
      cache.set(draft, validation);
      return validation;
    };
  }, [validate]);

  const rows = useMemo(
    () => (drafts ? classifyRows(drafts, cachedValidate, getKeys, existingKeys) : []),
    [drafts, cachedValidate, getKeys, existingKeys],
  );

  const selectBlockedReason = useCallback(
    (row: PreviewRow<TDraft, TValue>) =>
      row.status === "error"
        ? "エラーを直すと選べます"
        : row.status === "new" || allowDuplicates
          ? undefined
          : row.status === "existing"
            ? "登録済みと重複しているため選べません"
            : "前の行と重複しているため選べません",
    [allowDuplicates],
  );
  const selectedRows = rows.filter(
    (row) => selection[row.id] && selectBlockedReason(row) === undefined,
  );

  const startPreview = (nextDrafts: TDraft[]) => {
    const classified = classifyRows(nextDrafts, cachedValidate, getKeys, existingKeys);
    setDrafts(nextDrafts);
    setSelection(initialSelection(classified));
    setFilter("all");
    setVisibleIds(null);
    setEdited(false);
    list.reset();
  };

  const load = async (format: ImportFormat<TDraft>, text: string) => {
    setParseState({ loading: true, error: null });
    // 大きなファイルの解析は画面を止めるので、先に読み込み中の表示を描かせる
    await nextPaint();
    try {
      const parsed = await format.parse(text);
      const isMapped = "build" in parsed;
      const parsedRows = isMapped ? parsed.build(parsed.mapping) : parsed.rows;
      const parsedExcluded = isMapped ? [] : (parsed.excluded ?? []);
      if (parsedRows.length === 0) {
        const reasons = formatExcluded(parsedExcluded);
        setParseState({
          loading: false,
          error: `インポートできる行がありません${reasons ? `（除外: ${reasons}）` : ""}`,
        });
        return;
      }
      setMapped(isMapped ? parsed : null);
      setExcluded(parsedExcluded);
      startPreview(parsedRows);
      setParseState({ loading: false, error: null });
    } catch (error) {
      console.error(`${format.label} の読み取りに失敗しました`, error);
      setParseState({
        loading: false,
        error: `${format.label} として読み取れません: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  };

  /**
   * セルの編集を反映し、判定し直す。状態が変わった行は、新規になったら選び、
   * 新規でなくなったら外す（前の行の編集で後ろの行の重複が解ける場合も含む）。
   */
  // 列の定義を作り直すとセルの入力欄が作り直されてフォーカスが外れるので、
  // updateRow は描画をまたいで同じ関数にし、最新の行は ref から読む
  const latest = useRef({ drafts, rows });
  latest.current = { drafts, rows };

  const updateRow = useCallback(
    (row: PreviewRow<TDraft, TValue>, field: keyof TDraft, value: string) => {
      const { drafts: currentDrafts, rows: currentRows } = latest.current;
      if (!currentDrafts) return;
      const nextDrafts = [...currentDrafts];
      const index = Number(row.id);
      nextDrafts[index] = { ...currentDrafts[index], [field]: value } as TDraft;
      const nextRows = classifyRows(nextDrafts, cachedValidate, getKeys, existingKeys);
      latest.current = { drafts: nextDrafts, rows: nextRows };
      setDrafts(nextDrafts);
      setEdited(true);
      setSelection((current) => {
        const next = { ...current };
        nextRows.forEach((nextRow, i) => {
          if (nextRow.status === currentRows[i]?.status) return;
          if (nextRow.status === "new") next[nextRow.id] = true;
          else delete next[nextRow.id];
        });
        return next;
      });
    },
    [cachedValidate, getKeys, existingKeys],
  );

  useLeaveConfirm(
    drafts !== null && edited && !result,
    "プレビューで編集した内容を破棄してもよろしいですか？",
  );

  // 選択列の定義を作り直さないよう、描画をまたいで同じ関数にする
  const getRowLabel = useCallback(
    (row: PreviewRow<TDraft, TValue>) => {
      const label = rowLabel?.(row.draft);
      return `${Number(row.id) + 1}件目${label ? ` ${label}` : ""}`;
    },
    [rowLabel],
  );

  const tableColumns = useMemo(() => buildColumns(columns, updateRow), [columns, updateRow]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map((f) => [f.id, rows.filter((row) => matchesFilter(row.status, f.id)).length]),
      ) as Record<Filter, number>,
    [rows],
  );

  const filteredRows = useMemo(() => {
    if (!visibleIds) return rows;
    const byId = new Map(rows.map((row) => [row.id, row]));
    return visibleIds.flatMap((id) => byId.get(id) ?? []);
  }, [rows, visibleIds]);

  const arrange = (base: PreviewRow<TDraft, TValue>[], sort: string, order: SortOrder) => {
    const column = columns.find((c) => c.id === sort);
    return column
      ? sortPreviewIds(base, column.id, order, column.order)
      : base.map((row) => row.id);
  };

  const changeFilter = (next: Filter) => {
    setFilter(next);
    const { sort, order } = list.params;
    setVisibleIds(
      next === "all" && !sort
        ? null
        : arrange(
            rows.filter((row) => matchesFilter(row.status, next)),
            sort,
            order,
          ),
    );
    list.setPage(1);
  };

  const tableList = {
    ...list,
    setSort: (sort: string, order: SortOrder) => {
      list.setSort(sort, order);
      setVisibleIds(arrange(filteredRows, sort, order));
    },
  };

  /** 編集した内容を捨てる操作の前に確かめる */
  const confirmDiscardEdits = async () =>
    !edited ||
    (await confirm({
      title: "プレビューで編集した内容を破棄してもよろしいですか？",
      confirmLabel: "破棄",
      danger: true,
    }));

  /** 登録しなかった行（エラー・選択外・重複）だけで、プレビューをやり直す */
  const reviewRemaining = () => {
    if (!result || !drafts) return;
    const remaining = drafts.filter((_draft, index) => !result.submittedIds.has(String(index)));
    setResult(null);
    setMapped(null);
    setExcluded([]);
    importMutation.reset();
    startPreview(remaining);
  };

  const reset = () => {
    setSource({ text: "", fileName: null, formatId: null });
    setDrafts(null);
    setMapped(null);
    setResult(null);
    importMutation.reset();
  };

  if (result) {
    return (
      <section aria-labelledby="import-result-title" className="flex flex-col gap-4">
        <SectionHeading
          id="import-result-title"
          ref={resultTitleRef}
          tabIndex={-1}
          className={`${sectionTitleClass} focus:outline-hidden`}
        >
          インポートの結果
        </SectionHeading>
        <dl className="grid w-fit grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-text-secondary">登録</dt>
          <dd className="tabular-nums text-text-primary">{result.created}件</dd>
          {result.skipped !== undefined && (
            <>
              <dt className="text-text-secondary">登録済みのため除外</dt>
              <dd className="tabular-nums text-text-primary">{result.skipped}件</dd>
            </>
          )}
          <dt className="text-text-secondary">選択外</dt>
          <dd className="tabular-nums text-text-primary">{result.unselected}件</dd>
          {excluded.length > 0 && (
            <>
              <dt className="text-text-secondary">読み取りで除外</dt>
              <dd className="text-text-primary">{formatExcluded(excluded)}</dd>
            </>
          )}
        </dl>
        <div className="flex flex-wrap gap-2">
          {doneActions}
          {result.unselected > 0 && (
            <Button variant="secondary" outline icon={ListRestart} onClick={reviewRemaining}>
              未登録の行を見直す
            </Button>
          )}
          <Button variant="secondary" outline icon={ActionIcons.import} onClick={reset}>
            続けてインポート
          </Button>
        </div>
      </section>
    );
  }

  if (!drafts) {
    return (
      <ImportSource
        formats={formats}
        value={source}
        onChange={(value) => {
          setSource(value);
          setParseState((current) => ({ ...current, error: null }));
        }}
        onLoad={load}
        loading={parseState.loading}
        error={parseState.error}
      />
    );
  }

  const submitBlockedReason =
    selectedRows.length === 0
      ? "登録する行を選んでください"
      : maxRows !== undefined && selectedRows.length > maxRows
        ? `一度に登録できるのは${maxRows}件までです。選択を減らしてください`
        : undefined;

  const submit = () => {
    if (submitBlockedReason) return;
    const values = selectedRows.flatMap((row) => (row.value === undefined ? [] : [row.value]));
    const submittedIds = new Set(selectedRows.map((row) => row.id));
    importMutation.mutate(values, {
      onSuccess: (response) =>
        setResult({ ...response, unselected: rows.length - values.length, submittedIds }),
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {excluded.length > 0 && (
        <p role="status" className="text-sm text-text-secondary">
          {`読み取りで除外: ${formatExcluded(excluded)}`}
        </p>
      )}
      {mapped && (
        <ColumnMapping
          mapped={mapped}
          onChange={async (next) => {
            if (!(await confirmDiscardEdits())) return;
            setMapped(next);
            startPreview(next.build(next.mapping));
          }}
        />
      )}

      <DataTable
        label="インポートのプレビュー"
        // 表の下に登録のボタンが続くので、ページ全体をスクロールさせる
        fillScreen={false}
        columns={tableColumns}
        query={localPage(filteredRows, list.params)}
        list={tableList}
        getRowId={(row) => row.id}
        emptyMessage="この状態の行はありません。"
        errorTitle="インポートのプレビュー"
        rowSelection={selection}
        onRowSelectionChange={setSelection}
        getRowSelectBlockedReason={selectBlockedReason}
        getRowLabel={getRowLabel}
        toolbarStart={
          <>
            <SegmentedControl
              aria-label="表示する状態"
              value={filter}
              onChange={changeFilter}
              options={FILTERS.map((f) => ({ value: f.id, label: `${f.label} ${counts[f.id]}` }))}
            />
            <Button
              variant="secondary"
              size="sm"
              icon={ListChecks}
              onClick={() => setSelection(initialSelection(rows))}
            >
              新規をすべて選択
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={ActionIcons.close}
              onClick={() => setSelection({})}
            >
              選択を解除
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          icon={ActionIcons.import}
          onClick={submit}
          pending={importMutation.isPending}
          disabledReason={submitBlockedReason}
        >
          {`${selectedRows.length}件を登録`}
        </Button>
        <Button
          variant="secondary"
          outline
          icon={ActionIcons.back}
          onClick={async () => {
            if (await confirmDiscardEdits()) setDrafts(null);
          }}
          disabledReason={importMutation.isPending ? "登録中です" : undefined}
        >
          入力に戻る
        </Button>
      </div>
    </div>
  );
}

/** 見出しから項目が分からなかった列だけ、割当先を選ぶ */
function ColumnMapping<TDraft>({
  mapped,
  onChange,
}: {
  mapped: MappedColumns<TDraft>;
  onChange: (next: MappedColumns<TDraft>) => void;
}): React.ReactElement | null {
  // 最初に分からなかった列を覚えておき、割り当てた後も選び直せるようにする
  const [unknownColumns] = useState(() =>
    mapped.mapping.flatMap((field, index) => (field === null ? [index] : [])),
  );
  if (unknownColumns.length === 0) return null;
  return (
    <fieldset className="flex flex-wrap gap-4">
      <legend className="mb-2 text-sm font-medium text-text-primary">列の割当</legend>
      {unknownColumns.map((index) => {
        const current = mapped.mapping[index];
        const taken = new Set(mapped.mapping.filter((field, i) => field !== null && i !== index));
        return (
          <SelectField
            key={index}
            label={mapped.headers[index] || `${index + 1}列目`}
            className="w-48"
            value={current ?? ""}
            onChange={(e) => {
              const mapping = [...mapped.mapping];
              mapping[index] = e.target.value || null;
              onChange({ ...mapped, mapping });
            }}
          >
            <option value="">インポートしない</option>
            {mapped.fields
              .filter((field) => !taken.has(field.id))
              .map((field) => (
                <option key={field.id} value={field.id}>
                  {field.label}
                </option>
              ))}
          </SelectField>
        );
      })}
    </fieldset>
  );
}

function buildColumns<TDraft extends object, TValue>(
  columns: readonly ImportColumn<TDraft>[],
  updateRow: (row: PreviewRow<TDraft, TValue>, field: keyof TDraft, value: string) => void,
): DataColumn<PreviewRow<TDraft, TValue>>[] {
  const helper = createDataColumnHelper<PreviewRow<TDraft, TValue>>();
  return [
    helper.display({
      id: "status",
      header: "状態",
      enableSorting: false,
      cell: ({ row: { original: row } }) => {
        const { label, icon: Icon, className } = STATUS_DISPLAY[row.status];
        const rowError = row.errors[ROW_ERROR_KEY];
        return (
          <div className="flex flex-col gap-1">
            <span className={`inline-flex items-center gap-1 whitespace-nowrap ${className}`}>
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {label}
            </span>
            {rowError && <p className={fieldErrorClass}>{rowError}</p>}
          </div>
        );
      },
    }),
    ...columns.map((column) =>
      helper.accessor((row) => row.draft[column.id], {
        id: column.id,
        header: column.header,
        // 文字列の項目だけを並べる（表示だけの列は配列などの値を持つ）
        enableSorting: column.editable === true,
        meta: { className: column.className },
        cell: ({ row: { original: row } }) => {
          const error = row.errors[column.id];
          const content = column.editable ? (
            <EditableCell
              label={`${column.header}（${Number(row.id) + 1}件目）`}
              value={String(row.draft[column.id] ?? "")}
              error={error}
              onChange={(value) => updateRow(row, column.id, value)}
            />
          ) : (
            (column.render?.(row.draft) ?? String(row.draft[column.id] ?? ""))
          );
          return column.editable || !error ? (
            content
          ) : (
            <div className="flex flex-col gap-1">
              {content}
              <p className={fieldErrorClass}>{error}</p>
            </div>
          );
        },
      }),
    ),
  ];
}

const EditableCell: React.FC<{
  label: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}> = ({ label, value, error, onChange }) => {
  const errorId = useId();
  return (
    <div className="flex flex-col gap-1">
      <input
        className={`${compactFieldClass} w-full min-w-24`}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <p id={errorId} className={fieldErrorClass}>
          {error}
        </p>
      )}
    </div>
  );
};
