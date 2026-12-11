import {
  formatFileSize,
  MAX_SCAN_FILE_SIZE,
  type ScanRunFile,
  scanFileNameSchema,
} from "@riskarm/shared";
import { createFactory } from "hono/factory";
import { z } from "zod";
import type { AppEnv } from "../../app";
import { scanRunFiles } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { isConstraintError } from "../../shared/db-errors";
import { requireStorage } from "../../shared/storage";
import { zValidator } from "../../shared/validator";
import { findAccessibleScanRun } from "./query";
import { SCAN_RUN_NOT_FOUND, scanRunIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** 保存する Content-Type。配信時は使わず、一覧での表示だけに使う */
function contentTypeOf(header: string | undefined): string {
  const value = header?.split(";")[0].trim().toLowerCase() ?? "";
  return /^[\w.+-]+\/[\w.+-]+$/.test(value) && value.length <= 255 ? value : DEFAULT_CONTENT_TYPE;
}

/**
 * 本文をファイルそのものとして受け取り、R2 へストリームで書き込む。
 * multipart の formData() はファイル全体を Worker のメモリに読み込むため使わない。
 * R2 は長さの分からないストリームを受け付けないので Content-Length を必須にする。
 */
export const uploadScanFileHandler = factory.createHandlers(
  zValidator("param", scanRunIdParamSchema),
  zValidator("query", z.object({ name: scanFileNameSchema })),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const { name } = c.req.valid("query");

    const contentLength = c.req.header("Content-Length");
    if (!contentLength || !/^\d+$/.test(contentLength)) {
      return c.json({ error: "Content-Length を指定してください" }, 411);
    }
    const size = Number(contentLength);
    if (size > MAX_SCAN_FILE_SIZE) {
      return c.json(
        { error: `ファイルサイズが上限（${formatFileSize(MAX_SCAN_FILE_SIZE)}）を超えています` },
        413,
      );
    }
    const body = c.req.raw.body;
    if (size === 0 || !body) {
      return c.json({ error: "ファイルが空です" }, 400);
    }

    if (!(await findAccessibleScanRun(db, id, authenticatedUser(c)))) {
      return c.json({ error: SCAN_RUN_NOT_FOUND }, 404);
    }
    const storage = requireStorage(c);

    const storageKey = `scan-runs/${crypto.randomUUID()}`;
    const contentType = contentTypeOf(c.req.header("Content-Type"));
    try {
      await storage.put(storageKey, body, contentType);
    } catch (error) {
      console.error(
        "[scan-runs] 実行結果のファイルの保存に失敗しました:",
        { storageKey, size, contentType },
        error,
      );
      return c.json({ error: "ファイルを保存できませんでした" }, 500);
    }

    let file: ScanRunFile;
    try {
      [file] = await db
        .insert(scanRunFiles)
        .values({
          scanRunId: id,
          storageKey,
          filename: name,
          size,
          contentType,
          uploadedByUserId: authenticatedUser(c).id,
        })
        .returning({
          id: scanRunFiles.id,
          filename: scanRunFiles.filename,
          size: scanRunFiles.size,
          contentType: scanRunFiles.contentType,
          uploadedByUserId: scanRunFiles.uploadedByUserId,
          createdAt: scanRunFiles.createdAt,
        });
    } catch (error) {
      await storage.delete(storageKey).catch((deleteError: unknown) => {
        console.error(
          "[scan-runs] 記録を登録できなかったため保存したファイルを削除しようとしましたが、削除できませんでした:",
          { storageKey },
          deleteError,
        );
      });
      // 確認の後に記録が削除された場合
      if (isConstraintError(error, "foreignKey")) {
        return c.json({ error: SCAN_RUN_NOT_FOUND }, 404);
      }
      throw error;
    }
    return c.json(file, 201);
  },
);
