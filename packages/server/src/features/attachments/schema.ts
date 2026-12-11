import { ATTACHMENT_KEY_PATTERN, MAX_FILE_SIZE } from "@riskarm/shared";
import { z } from "zod";

export const MAX_REQUEST_SIZE = MAX_FILE_SIZE + 512 * 1024; // multipart のオーバーヘッド分
export const CACHE_CONTROL_ATTACHMENT = "private, max-age=31536000, immutable";

export const attachmentKeyParamSchema = z.object({
  key: z.string().regex(ATTACHMENT_KEY_PATTERN, "添付ファイルのキーの形式が正しくありません"),
});

export type AttachmentKeyParam = z.infer<typeof attachmentKeyParamSchema>;

/**
 * RFC 9110 Section 13.1.2 に準拠した If-None-Match の弱比較
 * - ワイルドカード '*' 対応
 * - 'W/' 弱検証子プレフィックスの正規化
 * - カンマ区切りの複数 ETag 対応
 */
export function isEtagMatch(ifNoneMatch: string | undefined, etag: string | undefined): boolean {
  if (!ifNoneMatch || !etag) {
    return false;
  }

  const trimmedHeader = ifNoneMatch.trim();
  if (trimmedHeader === "*") {
    return true;
  }

  const normalize = (tag: string) => tag.trim().replace(/^W\//, "");
  const normalizedTarget = normalize(etag);

  return trimmedHeader.split(",").some((candidate) => normalize(candidate) === normalizedTarget);
}
