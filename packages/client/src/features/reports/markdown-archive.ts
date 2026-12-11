import { PLAIN_ATTACHMENT_URL_SOURCE } from "@riskarm/shared";
import { strToU8, type Zippable, zipSync } from "fflate";
import { ApiError } from "../../shared/api/client";

const ATTACHMENT_DIR = "attachments/";

/**
 * 本文の添付URL（このアプリの相対パス）。直前に英数字や . / などが続くものは別のホストの URL の一部なので除く。
 * 抽出と書き換えに同じ正規表現を使い、取得した画像のリンクだけを書き換える
 */
const ATTACHMENT_URL = new RegExp(`(?<![\\w.:/-])${PLAIN_ATTACHMENT_URL_SOURCE}`, "g");

/**
 * Markdown と、本文が参照する添付画像の zip。画像はブラウザから 1 枚ずつ取得し（Worker から R2 を何度も呼ばない）、
 * attachments/ に置いてリンクを相対パスに書き換える。見つからない画像（404）はリンクを残して missing に返す。
 * shortcut: 画像と zip の全体をメモリに載せるので、合計が数百 MB になると失敗する。
 * 必要になったら fflate の Zip で Blob の断片に書き出す
 */
export async function buildMarkdownArchive(
  markdown: string,
  fetchAttachment: (key: string) => Promise<Blob>,
): Promise<{ blob: Blob; missing: string[] }> {
  const keys = [...new Set(Array.from(markdown.matchAll(ATTACHMENT_URL), (match) => match[1]))];
  const images = await Promise.all(
    keys.map(async (key) => {
      try {
        return { key, data: new Uint8Array(await (await fetchAttachment(key)).arrayBuffer()) };
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          console.error(`[markdown-archive] 本文が参照する添付画像がありません: ${key}`);
          return { key, data: null };
        }
        throw err;
      }
    }),
  );

  const files: Zippable = {};
  for (const { key, data } of images) {
    // 画像は圧縮済みなので、無圧縮で格納する
    if (data) files[`${ATTACHMENT_DIR}${key}`] = [data, { level: 0 }];
  }
  const rewritten = markdown.replace(ATTACHMENT_URL, (url, key: string) =>
    files[`${ATTACHMENT_DIR}${key}`] ? `${ATTACHMENT_DIR}${key}` : url,
  );
  files["report.md"] = strToU8(rewritten);

  return {
    blob: new Blob([zipSync(files)], { type: "application/zip" }),
    missing: images.filter((image) => !image.data).map((image) => image.key),
  };
}
