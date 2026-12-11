import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { scanRunFiles } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { canDelete, deleteStoredFiles, findAccessibleScanRun } from "./query";
import {
  SCAN_FILE_FORBIDDEN,
  SCAN_FILE_NOT_FOUND,
  SCAN_RUN_NOT_FOUND,
  scanRunFileParamSchema,
} from "./schema";

const factory = createFactory<AppEnv>();

export const deleteScanFileHandler = factory.createHandlers(
  zValidator("param", scanRunFileParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id, fileId } = c.req.valid("param");

    const run = await findAccessibleScanRun(db, id, authenticatedUser(c));
    if (!run) {
      return c.json({ error: SCAN_RUN_NOT_FOUND }, 404);
    }
    const fileCondition = and(eq(scanRunFiles.id, fileId), eq(scanRunFiles.scanRunId, id));
    const [file] = await db
      .select({
        storageKey: scanRunFiles.storageKey,
        uploadedByUserId: scanRunFiles.uploadedByUserId,
      })
      .from(scanRunFiles)
      .where(fileCondition);
    if (!file) {
      return c.json({ error: SCAN_FILE_NOT_FOUND }, 404);
    }
    const user = authenticatedUser(c);
    if (!canDelete(run, user) && !(user && file.uploadedByUserId === user.id)) {
      return c.json({ error: SCAN_FILE_FORBIDDEN }, 403);
    }

    // 確認の後に別の操作で削除されていても、R2 のオブジェクトの削除は冪等なので続ける
    await db.delete(scanRunFiles).where(fileCondition);
    await deleteStoredFiles(c.get("storage"), [file.storageKey]);
    return c.json({ success: true, id: fileId }, 200);
  },
);
