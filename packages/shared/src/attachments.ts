import { z } from "zod";

/** 添付ファイル（画像）の制約。サーバーの受理条件とクライアントの事前検証で共用する。 */
export const MAX_FILE_SIZE = 10 * 1024 * 1024;

export const MIME_TO_EXTENSION = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
} as const;

export type AllowedMimeType = keyof typeof MIME_TO_EXTENSION;
export type AllowedExtension = (typeof MIME_TO_EXTENSION)[AllowedMimeType];

export const ALLOWED_MIME_TYPES = Object.keys(MIME_TO_EXTENSION) as [
  AllowedMimeType,
  ...AllowedMimeType[],
];

const IMAGE_FORMAT_NAMES: Record<AllowedMimeType, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/gif": "GIF",
  "image/webp": "WebP",
  "image/svg+xml": "SVG",
};

/** 添付できる画像の形式を並べた文言（例: PNG、JPEG、GIF、WebP） */
export const ALLOWED_IMAGE_FORMATS_LABEL = Object.values(IMAGE_FORMAT_NAMES).join("、");

/** 小文字の MIME 型を渡すこと（大文字小文字の正規化は呼び出し側の責務） */
export function isAllowedMimeType(type: string): type is AllowedMimeType {
  return Object.hasOwn(MIME_TO_EXTENSION, type);
}

const MEBIBYTE = 1024 * 1024;

/** ファイルの大きさ。KB に切り上げて 1024 KB 未満なら KB、それ以上は MB（小数1桁。.0 は付けない） */
export function formatFileSize(bytes: number): string {
  const kilobytes = Math.ceil(bytes / 1024);
  return kilobytes < 1024
    ? `${kilobytes.toLocaleString("ja-JP")} KB`
    : `${Number((bytes / MEBIBYTE).toFixed(1)).toLocaleString("ja-JP")} MB`;
}

/** アップロードできない理由を返す。問題なければ null。 */
export function validateAttachmentFile(file: { type: string; size: number }): string | null {
  if (!isAllowedMimeType(file.type.toLowerCase())) {
    return `対応していないファイル形式です（${file.type || "不明"}）。${ALLOWED_IMAGE_FORMATS_LABEL} のみ添付できます`;
  }
  if (file.size === 0) return "ファイルが空です";
  if (file.size > MAX_FILE_SIZE) {
    return `ファイルサイズが上限（${formatFileSize(MAX_FILE_SIZE)}）を超えています`;
  }
  return null;
}

export const ATTACHMENT_PATH_PREFIX = "/api/attachments/";

/** 本文中の添付URLのキー（UUID と、アップロードで付く小文字の拡張子） */
export const ATTACHMENT_KEY_SOURCE =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\.(?:png|jpg|gif|webp|svg)";

/** 添付ファイルのキー全体。アップロードは小文字の拡張子でキーを作るので、大文字の拡張子は受理しない */
export const ATTACHMENT_KEY_PATTERN = new RegExp(`^${ATTACHMENT_KEY_SOURCE}$`);

/** 本文中の素の添付URL。後ろに ? が続く場合（署名済み）は対象外。キーは 1 番目のグループ */
export const PLAIN_ATTACHMENT_URL_SOURCE = `${ATTACHMENT_PATH_PREFIX}(${ATTACHMENT_KEY_SOURCE})(?!\\?)`;

// exp / sig の値の文字種と長さまで縛る（順序と個数は問わない）。緩くすると、分かち書きの無い
// 日本語では署名の直後に続く本文まで巻き込んで消える。sig は HMAC-SHA256 の base64url で常に 43 文字。
const SIGNATURE_PARAM = "(?:exp=\\d+|sig=[A-Za-z0-9_-]{43})";
const SIGNED_ATTACHMENT_URL = new RegExp(
  `(${ATTACHMENT_PATH_PREFIX}${ATTACHMENT_KEY_SOURCE})\\?${SIGNATURE_PARAM}(?:&${SIGNATURE_PARAM})*`,
  "g",
);

/** 署名パラメータを取り除き、保存用の素のURLへ戻す。クライアントが署名付きURLを送り返しても期限切れURLを DB に残さない */
export function stripAttachmentSignatures(
  text: string | undefined | null,
): string | undefined | null {
  if (!text) return text;
  return text.replace(SIGNED_ATTACHMENT_URL, "$1");
}

/** アップロードの応答。url は本文に貼る素の添付URL */
export const uploadResponseSchema = z.object({
  key: z.string().regex(ATTACHMENT_KEY_PATTERN),
  url: z.string(),
});

export type UploadResponse = z.infer<typeof uploadResponseSchema>;
