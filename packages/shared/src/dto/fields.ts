import { z } from "zod";

/** Finding・テンプレート・診断観点のタイトル */
export const titleField = z
  .string()
  .trim()
  .min(1, "タイトルを入力してください")
  .max(255, "タイトルは255文字以内で入力してください");

/** テンプレート・診断観点の分類 */
export const categoryField = z.string().trim().max(100, "分類は100文字以内で入力してください");

/** 楽観ロック用の version */
export const versionSchema = z.number().int().positive("versionは正の整数である必要があります");

/** インポートの結果。skipped は既にあるものと重複するため登録しなかった件数 */
export const importResultSchema = z.object({
  created: z.number().int(),
  skipped: z.number().int(),
});

/**
 * 一括操作で受け取る id の配列。1 件以上 max 件以内で、重複は除く
 *
 * @example
 * z.object({ testItemIds: uniqueIds("testItemIds", MAX_BULK_TEST_ITEMS) })
 */
export const uniqueIds = (name: string, max: number) =>
  z
    .array(z.number().int().positive(`${name}は正の整数である必要があります`))
    .min(1, `${name}を1件以上指定してください`)
    .max(max, `${name}は${max}件以内で指定してください`)
    .transform((ids) => [...new Set(ids)]);
