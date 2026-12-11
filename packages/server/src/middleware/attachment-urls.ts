import { ATTACHMENT_PATH_PREFIX } from "@riskarm/shared";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../app";
import { signAttachmentUrlsInText } from "../shared/attachment-signing";

const UNSIGNED_PATH_PREFIX = "/api/sync/";

/**
 * JSON レスポンス中の素の添付URLへ署名を付与する。ハンドラごとに呼ぶと、呼び忘れが 401 の画像を生むのでレスポンス境界で一括して行う。
 * `JSON.stringify` は `/` をエスケープしないので、本文のテキストを直接置換すれば入れ子の構造も辿らずに扱える。
 */
export const signAttachmentUrlsInResponse = createMiddleware<AppEnv>(async (c, next) => {
  await next();

  // 同期 CLI はファイルに保存するので、期限で変わる署名を付けずに保存値のまま返す
  if (c.req.path.startsWith(UNSIGNED_PATH_PREFIX)) return;

  const res = c.res;
  if (!res.body) return;
  // 添付ファイル本体などのバイナリ応答を壊さない
  if (!res.headers.get("content-type")?.includes("application/json")) return;

  // 一度読むと元の body は使えなくなるため、以降は必ず差し替える
  const text = await res.text();
  const signed = text.includes(ATTACHMENT_PATH_PREFIX)
    ? await signAttachmentUrlsInText(text, c.env?.ATTACHMENT_SIGNING_KEY)
    : text;

  // 戻り値は finalized 済みのレスポンスに対して無視されるため、c.res へ代入する
  c.res = new Response(signed, res);
  // セッターが旧ヘッダを引き継ぐため、本文長の変化に合わせて代入後に削除する
  c.res.headers.delete("content-length");
});
