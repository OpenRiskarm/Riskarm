import {
  PERSPECTIVE_TARGET_LABELS,
  PerspectiveTarget,
  type PerspectiveTransfer,
  perspectiveTransferKey,
  perspectiveTransferPerspectiveSchema,
  perspectiveTransferTemplateSchema,
} from "@riskarm/shared";
import {
  fromZodResult,
  ROW_ERROR_KEY,
  type RowValidation,
} from "../../shared/components/import-wizard/import-preview";
import type { ImportColumn, ImportFormat } from "../../shared/components/import-wizard/types";
import { isRecord } from "../../shared/utils/is-record";

export type TransferKind = "template" | "perspective";

const TRANSFER_KIND_LABELS: Record<TransferKind, string> = {
  template: "テンプレート",
  perspective: "診断観点",
};

/**
 * プレビューの1行。タイトルと分類はプレビューで直せるよう文字列で持ち、それ以外の項目は raw のまま送る。
 * defaultTemplate は表示だけに使う（送る値は raw の値を検証したもの）
 */
export interface TransferDraft {
  kind: TransferKind;
  title: string;
  category: string;
  defaultTemplate: string;
  /** 診断観点の対象。表示だけに使う。テンプレートは空 */
  target: string;
  raw: Record<string, unknown>;
}

export type TransferValue =
  | { kind: "template"; item: PerspectiveTransfer["templates"][number] }
  | { kind: "perspective"; item: PerspectiveTransfer["perspectives"][number] };

/** 表に列のある項目。それ以外の項目のエラーは行のエラーとして状態の列に出す */
const EDITABLE_FIELDS = new Set(["title", "category"]);

const text = (value: unknown) => (typeof value === "string" ? value : "");

const toDrafts = (kind: TransferKind, items: unknown, key: string): TransferDraft[] => {
  if (!Array.isArray(items)) throw new Error(`${key} が配列ではありません`);
  return items.map((item, index) => {
    if (!isRecord(item)) throw new Error(`${key} の${index + 1}件目がオブジェクトではありません`);
    return {
      kind,
      title: text(item.title),
      category: text(item.category),
      defaultTemplate: text(item.defaultTemplate),
      // version 1 のファイルで対象の無い診断観点は、エンドポイントを対象にする
      target:
        kind === "perspective"
          ? item.target === undefined
            ? PerspectiveTarget.ENDPOINT
            : text(item.target)
          : "",
      raw: item,
    };
  });
};

/** 診断観点とテンプレートの一覧でエクスポートした JSON ファイル */
export const perspectiveTransferFormat: ImportFormat<TransferDraft> = {
  id: "riskarm-perspectives",
  label: "診断観点とテンプレートの JSON",
  accept: ".json,application/json",
  // 貼り付けの入力のたびに呼ばれるので、全体を読まずに先頭だけで判定する（エクスポートは version を先頭に書く）
  detect: (value) => /^\s*\{\s*"version"\s*:\s*1\b/.test(value),
  parse: async (value) => {
    let file: unknown;
    try {
      file = JSON.parse(value);
    } catch (error) {
      throw new Error("JSON の形式ではありません", { cause: error });
    }
    if (!isRecord(file) || file.version !== 1) {
      throw new Error("version が 1 ではありません");
    }
    return {
      rows: [
        ...toDrafts("template", file.templates, "templates"),
        ...toDrafts("perspective", file.perspectives, "perspectives"),
      ],
    };
  },
};

export function validateTransferDraft(draft: TransferDraft): RowValidation<TransferValue> {
  const input: Record<string, unknown> = {
    ...draft.raw,
    title: draft.title,
    category: draft.category,
  };
  // 文字列でない元の値は、プレビューで直すまで元の値で検証し、型の誤りとして示す
  for (const field of EDITABLE_FIELDS) {
    const original = draft.raw[field];
    if (original !== undefined && typeof original !== "string" && input[field] === "") {
      input[field] = original;
    }
  }
  const result =
    draft.kind === "template"
      ? fromZodResult(perspectiveTransferTemplateSchema.safeParse(input))
      : fromZodResult(perspectiveTransferPerspectiveSchema.safeParse(input));
  if ("value" in result) {
    return { value: { kind: draft.kind, item: result.value } as TransferValue };
  }
  const errors: Record<string, string> = {};
  for (const [field, message] of Object.entries(result.errors)) {
    if (EDITABLE_FIELDS.has(field) || field === ROW_ERROR_KEY) errors[field] ??= message;
    else errors[ROW_ERROR_KEY] ??= `${field}: ${message}`;
  }
  return { errors };
}

/** 重複の判定のキー。テンプレートと診断観点は同じタイトルでも重複としない。診断観点はサーバーと同じ規則で対象も見る */
export const templateRowKey = (title: string) => `template:${title}`;
export const perspectiveRowKey = (item: Parameters<typeof perspectiveTransferKey>[0]) =>
  `perspective:${perspectiveTransferKey(item)}`;

export const transferRowKeys = (value: TransferValue) => [
  value.kind === "template" ? templateRowKey(value.item.title) : perspectiveRowKey(value.item),
];

export function toTransferFile(values: readonly TransferValue[]): PerspectiveTransfer {
  return {
    version: 1,
    templates: values.flatMap((value) => (value.kind === "template" ? [value.item] : [])),
    perspectives: values.flatMap((value) => (value.kind === "perspective" ? [value.item] : [])),
  };
}

export const TRANSFER_IMPORT_COLUMNS: ImportColumn<TransferDraft>[] = [
  {
    id: "kind",
    header: "種類",
    render: (draft) => TRANSFER_KIND_LABELS[draft.kind],
    className: "whitespace-nowrap",
  },
  { id: "title", header: "タイトル", editable: true },
  { id: "category", header: "分類", editable: true },
  {
    id: "target",
    header: "対象",
    render: (draft) => PERSPECTIVE_TARGET_LABELS[draft.target as PerspectiveTarget] ?? draft.target,
  },
  { id: "defaultTemplate", header: "既定のテンプレート", render: (draft) => draft.defaultTemplate },
];
