import { z } from "zod";
import { PerspectiveTarget, perspectiveTargetValues } from "../enums";
import { referenceSchema, referencesInputSchema } from "../reference";
import { attributeIdsSchema, attributeInputSchema } from "./attributes";
import { httpMethodSchema } from "./endpoints";
import { categoryField, importResultSchema, titleField, versionSchema } from "./fields";
import {
  choiceFilterSchema,
  deletedFilterSchema,
  listQuerySchema,
  listResponseSchema,
  positiveId,
  selectOptionSchema,
  textFilterSchema,
} from "./list";
import { createTemplateSchema } from "./templates";

/** 診断観点が無い・削除済みのときの応答の error */
export const PERSPECTIVE_NOT_FOUND = "診断観点が見つかりません";

export const perspectiveResponseSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  category: z.string(),
  description: z.string(),
  procedure: z.string(),
  remediation: z.string(),
  references: z.array(referenceSchema),
  /** 診断項目の対象。作成後は変えない */
  target: z.enum(perspectiveTargetValues),
  /** 空配列は全メソッドに適用する。target が ENDPOINT のときだけ使う */
  appliesToMethods: z.array(z.string()),
  attributeIds: z.array(z.number().int()),
  defaultTemplateId: z.number().int().nullable(),
  /** 使えるドメイン。null はすべてのドメインで使える（グローバル） */
  domain: z.object({ id: z.number().int(), name: z.string(), deleted: z.boolean() }).nullable(),
  sortOrder: z.number().int(),
  deleted: z.boolean(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type PerspectiveResponse = z.infer<typeof perspectiveResponseSchema>;

/** 一覧には本文（description / procedure / remediation / references）を含めない */
export const perspectiveListItemSchema = perspectiveResponseSchema.omit({
  description: true,
  procedure: true,
  remediation: true,
  references: true,
});

export type PerspectiveListItem = z.infer<typeof perspectiveListItemSchema>;

export const perspectiveSortKeys = [
  "sortOrder",
  "id",
  "title",
  "category",
  "updatedAt",
  "deletedAt",
] as const;
export type PerspectiveSortKey = (typeof perspectiveSortKeys)[number];

export const perspectiveListResponseSchema = listResponseSchema(perspectiveListItemSchema);
export type PerspectiveListResponse = z.infer<typeof perspectiveListResponseSchema>;

/**
 * 選択肢。診断項目の追加で対象に合わない組み合わせを送る前に示せるよう、分類と対象、対象メソッドを含める。
 * 分類ごとの表示とドメインの属性による振り分けのため、属性も含める
 */
export const perspectiveOptionSchema = selectOptionSchema.extend({
  category: z.string(),
  /** null はグローバル */
  domainId: z.number().int().nullable(),
  target: z.enum(perspectiveTargetValues),
  appliesToMethods: z.array(z.string()),
  attributeIds: z.array(z.number().int()),
});

export type PerspectiveOption = z.infer<typeof perspectiveOptionSchema>;

/** 診断観点の対象メソッドがエンドポイントのメソッドに当てはまるか。対象メソッドが空なら全メソッドに当てはまる */
export const appliesToMethod = (appliesToMethods: readonly string[], method: string): boolean =>
  appliesToMethods.length === 0 || appliesToMethods.includes(method);

/** 一覧のスコープの条件でグローバルを表す値（一覧 API の domainId と、画面の URL で使う） */
export const GLOBAL_SCOPE = "global";

export const listPerspectivesQuerySchema = listQuerySchema(perspectiveSortKeys).extend({
  ...deletedFilterSchema.shape,
  category: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((category) => category || undefined),
  title: textFilterSchema,
  target: choiceFilterSchema(perspectiveTargetValues),
  /** このメソッドに当てはまる診断観点（対象メソッドが空ならすべてに当てはまる） */
  method: z.preprocess((value) => (value === "" ? undefined : value), httpMethodSchema.optional()),
  /** この属性を付けた診断観点 */
  attributeId: positiveId("attributeId").optional(),
  /** このドメインで使える診断観点（グローバルを含む）。GLOBAL_SCOPE はグローバルだけ。domain は名前の部分一致 */
  domain: textFilterSchema,
  domainId: z
    .union([z.literal(GLOBAL_SCOPE), positiveId("domainId")], {
      error: `domainIdは正の整数か ${GLOBAL_SCOPE} を指定してください`,
    })
    .optional(),
});

export const perspectiveOptionsQuerySchema = z.object({
  /** 省略するとグローバルの診断観点だけ */
  domainId: positiveId("domainId").optional(),
});

export const perspectiveCategoriesQuerySchema = deletedFilterSchema;

/** 診断観点の入力項目。既定値を持たない。作成は既定値を付け、更新は各項目を省略可能にして使う */
export const perspectiveInputFields = {
  title: titleField,
  category: categoryField,
  description: z.string().max(20_000, "診断観点は20000文字以内で入力してください"),
  procedure: z.string().max(20_000, "確認方法は20000文字以内で入力してください"),
  remediation: z.string().max(20_000, "対策方法は20000文字以内で入力してください"),
  references: referencesInputSchema,
  appliesToMethods: z
    .array(httpMethodSchema)
    .max(20, "対象メソッドは20個以内で入力してください")
    .transform((methods) => [...new Set(methods)]),
  attributeIds: attributeIdsSchema,
  defaultTemplateId: z.number().int().positive().nullable(),
  sortOrder: z
    .number({ error: "表示順は整数で入力してください" })
    .int("表示順は整数で入力してください")
    .min(-1_000_000, "表示順は-1000000以上で入力してください")
    .max(1_000_000, "表示順は1000000以下で入力してください"),
};

/** 対象メソッドはエンドポイント対象のときだけ使う。遷移フロー対象なら空にする */
const clearMethodsForFlow = <T extends { target: PerspectiveTarget; appliesToMethods: string[] }>(
  input: T,
): T => (input.target === PerspectiveTarget.FLOW ? { ...input, appliesToMethods: [] } : input);

const createPerspectiveObjectSchema = z.object({
  ...perspectiveInputFields,
  category: perspectiveInputFields.category.default(""),
  description: perspectiveInputFields.description.default(""),
  procedure: perspectiveInputFields.procedure.default(""),
  remediation: perspectiveInputFields.remediation.default(""),
  references: perspectiveInputFields.references.default([]),
  appliesToMethods: perspectiveInputFields.appliesToMethods.default([]),
  attributeIds: perspectiveInputFields.attributeIds.default([]),
  defaultTemplateId: perspectiveInputFields.defaultTemplateId.default(null),
  sortOrder: perspectiveInputFields.sortOrder.default(0),
  /** 作成後は変えない（更新の schema に含めない）。移行用ファイルの version 1 には無く、ENDPOINT になる */
  target: z.enum(perspectiveTargetValues).default("ENDPOINT"),
  /** null はグローバル。作成後は変えない（更新の schema に含めない） */
  domainId: z
    .number()
    .int()
    .positive("domainIdは正の整数である必要があります")
    .nullable()
    .default(null),
});

export const createPerspectiveSchema = createPerspectiveObjectSchema.transform(clearMethodsForFlow);

/** 部分更新。省略したフィールドは現在値を保つ */
/** version は同期 CLI だけが送る。送られたときだけ一致を確かめる */
export const updatePerspectiveSchema = z
  .object(perspectiveInputFields)
  .partial()
  .extend({ version: versionSchema.optional() });

/** 診断観点・テンプレートの移行用ファイルの属性。DB ごとに id が違うため名前で持つ */
const transferAttributesField = z
  .array(attributeInputSchema.shape.name)
  .max(50, "属性は50個以内で指定してください")
  .default([]);

/**
 * 診断観点とテンプレートのエクスポート・インポートのファイル。DB ごとに違う id は含めない。
 * 既定のテンプレートはタイトルで指し、同じタイトルが複数あれば id の小さいものを使う
 */
export const perspectiveTransferTemplateSchema = createTemplateSchema
  .omit({ attributeIds: true })
  .extend({ attributes: transferAttributesField });

/** グローバルの診断観点だけ */
export const perspectiveTransferPerspectiveSchema = createPerspectiveObjectSchema
  .omit({ attributeIds: true, defaultTemplateId: true, domainId: true })
  .extend({
    attributes: transferAttributesField,
    defaultTemplate: titleField.nullable().default(null),
  })
  .transform(clearMethodsForFlow);

export const perspectiveTransferSchema = z.object({
  version: z.literal(1),
  templates: z.array(perspectiveTransferTemplateSchema),
  perspectives: z.array(perspectiveTransferPerspectiveSchema),
});

export type PerspectiveTransfer = z.infer<typeof perspectiveTransferSchema>;

/** インポートの重複の判定のキー。対象が違えば同じタイトルでも別の診断観点として扱う */
export const perspectiveTransferKey = (item: { target: PerspectiveTarget; title: string }) =>
  `${item.target}:${item.title}`;

/** skipped は同じタイトルが既にある（診断観点は削除されていないグローバルのもので、対象も同じもの）、またはファイル内の先の項目と重複するため追加しなかった件数 */
export const perspectiveImportResponseSchema = z.object({
  templates: importResultSchema,
  perspectives: importResultSchema,
});

export type PerspectiveImportResponse = z.infer<typeof perspectiveImportResponseSchema>;
