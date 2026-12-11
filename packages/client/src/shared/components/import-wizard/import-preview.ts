import type { SortOrder } from "@riskarm/shared";
/** 1行の検証結果。errors のキーは項目名（列の id）、項目に結び付かないものは "_row" */
export type RowValidation<TValue> = { value: TValue } | { errors: Record<string, string> };

export type RowStatus = "new" | "existing" | "duplicateInFile" | "error";

export interface PreviewRow<TDraft, TValue> {
  /** インポートするデータでの位置。編集しても変わらない */
  id: string;
  draft: TDraft;
  status: RowStatus;
  value?: TValue;
  errors: Record<string, string>;
}

export const ROW_ERROR_KEY = "_row";

/**
 * 行を検証し、重複を判定する。
 * 既存のキーと重なる行は existing、インポートするデータ内で前の行と重なる行は duplicateInFile にする（前の行を残す）。
 * エラーの行は重複の判定に加えない（直すまでキーが確定しないため）。
 */
export function classifyRows<TDraft, TValue>(
  drafts: readonly TDraft[],
  validate: (draft: TDraft) => RowValidation<TValue>,
  getKeys: (value: TValue) => string[],
  existingKeys: ReadonlySet<string>,
): PreviewRow<TDraft, TValue>[] {
  const seen = new Set<string>();
  return drafts.map((draft, index) => {
    const id = String(index);
    const result = validate(draft);
    if ("errors" in result) {
      return { id, draft, status: "error", errors: result.errors };
    }
    const keys = getKeys(result.value);
    const status: RowStatus = keys.some((key) => existingKeys.has(key))
      ? "existing"
      : keys.some((key) => seen.has(key))
        ? "duplicateInFile"
        : "new";
    for (const key of keys) seen.add(key);
    return { id, draft, status, value: result.value, errors: {} };
  });
}

/** zod の safeParse の結果を行の検証結果にする。項目ごとに最初のエラーだけを残す */
export function fromZodResult<TValue>(
  result:
    | { success: true; data: TValue }
    | {
        success: false;
        error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] };
      },
): RowValidation<TValue> {
  if (result.success) return { value: result.data };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const [field] = issue.path;
    const key = typeof field === "string" ? field : ROW_ERROR_KEY;
    errors[key] ??= issue.message;
  }
  return { errors };
}

const collator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });

/**
 * プレビューの行を1つの列の値で並べた id の順。数字は数として比べ、空の値は向きに関わらず末尾にする。
 * order を渡した列（HTTP メソッドなど）はその順に並べ、order に無い値はその後ろに置く。
 */
export function sortPreviewIds<TDraft, TValue>(
  rows: readonly PreviewRow<TDraft, TValue>[],
  columnId: keyof TDraft,
  direction: SortOrder,
  order?: readonly string[],
): string[] {
  const rank = new Map(order?.map((value, index) => [value.toUpperCase(), index]));
  const keyOf = (row: PreviewRow<TDraft, TValue>) => String(row.draft[columnId] ?? "").trim();
  const sign = direction === "desc" ? -1 : 1;
  return [...rows]
    .sort((a, b) => {
      const x = keyOf(a);
      const y = keyOf(b);
      if (!x || !y) return x ? -1 : y ? 1 : 0;
      const rankX = rank.get(x.toUpperCase()) ?? rank.size;
      const rankY = rank.get(y.toUpperCase()) ?? rank.size;
      return sign * (rankX - rankY || collator.compare(x, y));
    })
    .map((row) => row.id);
}
