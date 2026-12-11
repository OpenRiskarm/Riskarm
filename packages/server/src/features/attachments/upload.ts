import {
  ALLOWED_MIME_TYPES,
  formatFileSize,
  isAllowedMimeType,
  MAX_FILE_SIZE,
  MIME_TO_EXTENSION,
  type UploadResponse,
} from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { requireStorage } from "../../shared/storage";
import { MAX_REQUEST_SIZE } from "./schema";

const factory = createFactory<AppEnv>();

export const uploadAttachmentHandler = factory.createHandlers(async (c) => {
  const contentLength = c.req.header("Content-Length");
  if (contentLength && Number.parseInt(contentLength, 10) > MAX_REQUEST_SIZE) {
    return c.json(
      { error: `リクエストが大きすぎます（上限 ${formatFileSize(MAX_REQUEST_SIZE)}）` },
      413,
    );
  }

  const storage = requireStorage(c);

  let formData: FormData;
  try {
    formData = await c.req.formData();
  } catch (error) {
    console.error("[attachments] フォームデータの解析に失敗しました:", error);
    return c.json({ error: "フォームデータを読み取れません" }, 400);
  }

  const fileEntry = formData.get("file");
  if (!fileEntry || !(fileEntry instanceof File)) {
    return c.json({ error: "file フィールドに画像ファイルを指定してください" }, 400);
  }

  const mimeType = fileEntry.type.toLowerCase();
  if (!isAllowedMimeType(mimeType)) {
    return c.json(
      {
        error: `対応していないファイル形式です（${ALLOWED_MIME_TYPES.join(", ")} に対応しています）`,
      },
      400,
    );
  }

  if (fileEntry.size === 0) {
    return c.json({ error: "ファイルが空です" }, 400);
  }

  if (fileEntry.size > MAX_FILE_SIZE) {
    return c.json(
      { error: `ファイルが大きすぎます（上限 ${formatFileSize(MAX_FILE_SIZE)}）` },
      413,
    );
  }

  const key = `${crypto.randomUUID()}${MIME_TO_EXTENSION[mimeType]}`;

  try {
    await storage.put(key, fileEntry.stream(), mimeType);
  } catch (error) {
    console.error(
      "[attachments] 添付ファイルの保存に失敗しました:",
      { key, mimeType, size: fileEntry.size },
      error,
    );
    return c.json({ error: "添付ファイルを保存できませんでした" }, 500);
  }

  const responseBody: UploadResponse = {
    key,
    url: `/api/attachments/${key}`,
  };

  return c.json(responseBody, 201);
});
