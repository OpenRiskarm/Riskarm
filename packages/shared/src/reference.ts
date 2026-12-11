import { z } from "zod";
import { isHttpUrl } from "./url";

export const REFERENCE_TITLE_MAX = 500;
export const REFERENCE_URL_MAX = 2048;
export const REFERENCES_MAX = 50;

/** 空の発行元は持たない */
const publisherField = z
  .string()
  .trim()
  .max(100, "発行元は100文字以内で入力してください")
  .transform((publisher) => publisher || undefined)
  .optional();

export const referenceSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "参考文献のタイトルを入力してください")
    .max(
      REFERENCE_TITLE_MAX,
      `参考文献のタイトルは${REFERENCE_TITLE_MAX}文字以内で入力してください`,
    ),
  url: z
    .string()
    .trim()
    .max(REFERENCE_URL_MAX, `参考文献の URL は${REFERENCE_URL_MAX}文字以内で入力してください`)
    .refine((val) => val === "" || isHttpUrl(val), "参考文献の URL は http(s) で入力してください"),
  publisher: publisherField,
});

export type Reference = z.infer<typeof referenceSchema>;

/**
 * 旧形式（URL などの文字列1つ）を `{ title, url }` にする（発行元はユーザーが書く値なので付けない）。それ以外の値はそのまま返す。
 * 旧形式は長さを検証せずに保存していたので、変換結果が入力の上限に収まるよう title を切り詰め、
 * 上限を超える URL はリンクにしない。
 */
function fromLegacyReference(val: unknown): unknown {
  if (typeof val !== "string") return val;
  const text = val.trim();
  // サロゲートペアの途中で切ると文字化けするので、残った上位サロゲートも除く
  const title = text.slice(0, REFERENCE_TITLE_MAX).replace(/[\uD800-\uDBFF]$/, "");
  if (!isHttpUrl(text) || text.length > REFERENCE_URL_MAX) return { title, url: "" };
  return { title, url: text };
}

/**
 * 参考文献の入力。旧形式（URL などの文字列1つ）も受け付け、`{ title, url, publisher }` に揃える。
 *
 * @example
 * referenceInputSchema.parse("https://owasp.org/Top10/")
 * // => { title: "https://owasp.org/Top10/", url: "https://owasp.org/Top10/" }
 */
export const referenceInputSchema = z.preprocess(fromLegacyReference, referenceSchema);

export const referencesInputSchema = z
  .array(referenceInputSchema)
  .max(REFERENCES_MAX, `参考文献は${REFERENCES_MAX}件以内で入力してください`);

/**
 * DB に保存済みの参考文献を読む。旧形式の文字列を変換し、空の文字列は除く。
 * 読み込み結果は referencesInputSchema を通る形にする（旧データを含む項目も編集画面から保存できるように）。
 * 件数の上限を超える旧データは先頭から上限までを使い、警告を記録する。
 */
export const storedReferencesSchema = z
  .array(
    z.preprocess(
      fromLegacyReference,
      z.object({ title: z.string(), url: z.string(), publisher: publisherField }),
    ),
  )
  .transform((refs): Reference[] => {
    const filled = refs.filter((ref) => ref.title !== "" || ref.url !== "");
    if (filled.length > REFERENCES_MAX) {
      console.warn(
        `参考文献が${filled.length}件あります。先頭の${REFERENCES_MAX}件だけを使います`,
        filled.slice(REFERENCES_MAX),
      );
    }
    return filled.slice(0, REFERENCES_MAX);
  });
