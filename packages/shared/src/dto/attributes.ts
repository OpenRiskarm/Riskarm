import { z } from "zod";
import { versionSchema } from "./fields";

export const ATTRIBUTE_NOT_FOUND = "属性が見つかりません";
export const ATTRIBUTE_NAME_DUPLICATED = "同じ名前の属性があります";

export const attributeResponseSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AttributeResponse = z.infer<typeof attributeResponseSchema>;

export const attributeInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "名前を入力してください")
    .max(50, "名前は50文字以内で入力してください"),
});
export type AttributeInput = z.infer<typeof attributeInputSchema>;
/** version は同期 CLI だけが送る。送られたときだけ一致を確かめる */
export const updateAttributeSchema = attributeInputSchema.extend({
  version: versionSchema.optional(),
});

/** 属性の id ごとの使用数。削除済みの診断観点とドメインは数えない。使われていない属性は含まない */
export type AttributeUsage = Record<
  number,
  { perspectives: number; templates: number; domains: number }
>;

/** 診断観点・テンプレート・ドメインに付ける属性の id。存在しない id はサーバーが保存前に除く */
export const attributeIdsSchema = z
  .array(z.number().int().positive())
  .max(50, "属性は50個以内で指定してください")
  .transform((ids) => [...new Set(ids)]);

/** 項目（診断観点・テンプレート）がドメインに該当するか。属性の無い項目は共通としてどのドメインにも該当する */
export const matchesDomainAttributes = (
  itemIds: readonly number[],
  domainIds: readonly number[],
): boolean => itemIds.length === 0 || itemIds.some((id) => domainIds.includes(id));
