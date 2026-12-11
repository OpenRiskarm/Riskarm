import { z } from "zod";
import { feasibilityValues, riskLevelFilterValues, severityValues } from "../enums";
import { attributeIdsSchema } from "./attributes";
import { categoryField, versionSchema } from "./fields";
import {
  findingContentCreateFields,
  findingContentInputFields,
  findingContentSchema,
} from "./findings";
import {
  choiceFilterSchema,
  deletedFilterSchema,
  listQuerySchema,
  listResponseSchema,
  positiveId,
  selectOptionSchema,
  textFilterSchema,
} from "./list";

/** テンプレートは Finding から担当・状態・所属ドメイン・発生箇所を除き、選択の画面で使う分類と属性を加えた形 */
export const templateResponseSchema = findingContentSchema
  .omit({
    domainId: true,
    assignedUserId: true,
    reviewerUserId: true,
    status: true,
    locations: true,
  })
  .extend({
    category: z.string(),
    attributeIds: z.array(z.number().int()),
    deleted: z.boolean(),
    deletedAt: z.string().nullable(),
  });

export type TemplateResponse = z.infer<typeof templateResponseSchema>;

/** 一覧には本文を含めない */
export const templateListItemSchema = templateResponseSchema.pick({
  id: true,
  title: true,
  notFound: true,
  severity: true,
  feasibility: true,
  riskLevel: true,
  category: true,
  attributeIds: true,
  deleted: true,
  deletedAt: true,
});
export type TemplateListItem = z.infer<typeof templateListItemSchema>;

export const templateListResponseSchema = listResponseSchema(templateListItemSchema);
export type TemplateListResponse = z.infer<typeof templateListResponseSchema>;

export const templateSortKeys = [
  "title",
  "riskLevel",
  "severity",
  "feasibility",
  "id",
  "deletedAt",
] as const;

/** 選択肢。ラベルは題名だけにし、危険度と未検出用の印は表示する側が templateOptionLabel で付ける */
export const templateOptionSchema = selectOptionSchema.extend(
  templateResponseSchema.pick({
    category: true,
    attributeIds: true,
    notFound: true,
    riskLevel: true,
  }).shape,
);
export type TemplateOption = z.infer<typeof templateOptionSchema>;

/** 題名の表示。未検出用のテンプレートには印を付ける */
export const templateDisplayTitle = ({ title, notFound }: { title: string; notFound: boolean }) =>
  notFound ? `[未検出用] ${title}` : title;

/** 選択肢の表示名。未検出用の印か危険度を題名に付ける */
export const templateOptionLabel = (option: TemplateOption): string =>
  option.notFound
    ? templateDisplayTitle({ title: option.label, notFound: true })
    : `${option.label} (${option.riskLevel})`;

export const templateCategoriesQuerySchema = deletedFilterSchema;

export const listTemplatesQuerySchema = listQuerySchema(templateSortKeys).extend({
  ...deletedFilterSchema.shape,
  title: textFilterSchema,
  /** 分類の完全一致 */
  category: textFilterSchema,
  riskLevel: choiceFilterSchema(riskLevelFilterValues),
  severity: choiceFilterSchema(severityValues),
  feasibility: choiceFilterSchema(feasibilityValues),
  /** この属性を付けたテンプレート */
  attributeId: positiveId("attributeId").optional(),
});

export const createTemplateSchema = z.object({
  ...findingContentCreateFields,
  category: categoryField.default(""),
  attributeIds: attributeIdsSchema.default([]),
});

export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;

/** 部分更新。省略したフィールドは現在値を保つ */
export const updateTemplateSchema = z
  .object({
    ...findingContentInputFields,
    category: categoryField,
    attributeIds: attributeIdsSchema,
  })
  .partial()
  // 送ると、取得した後に他の更新があったとき 409 になる。画面は送らない（後の保存が有効）
  .extend({ version: versionSchema.optional() });

export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;
