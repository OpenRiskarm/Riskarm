import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, scanRunFiles, scanRuns } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { contentDisposition } from "../../shared/content-disposition";
import { requireStorage } from "../../shared/storage";
import { zValidator } from "../../shared/validator";
import { SCAN_FILE_NOT_FOUND, scanRunFileParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/**
 * アップロードされた HTML なども扱うので、ブラウザで開かせずに必ずダウンロードさせる。
 * 一覧の Content-Type は使わず octet-stream で返す。
 */
export const downloadScanFileHandler = factory.createHandlers(
  zValidator("param", scanRunFileParamSchema),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { id, fileId } = c.req.valid("param");

    const [file] = await db
      .select({
        storageKey: scanRunFiles.storageKey,
        filename: scanRunFiles.filename,
        domainDeleted: domains.deleted,
      })
      .from(scanRunFiles)
      .innerJoin(scanRuns, eq(scanRuns.id, scanRunFiles.scanRunId))
      .innerJoin(domains, eq(domains.id, scanRuns.domainId))
      .where(and(eq(scanRunFiles.id, fileId), eq(scanRunFiles.scanRunId, id)));
    if (!file || (file.domainDeleted && !user.isAdmin)) {
      return c.json({ error: SCAN_FILE_NOT_FOUND }, 404);
    }

    const storage = requireStorage(c);
    const object = await storage.get(file.storageKey);
    if (!object) {
      console.error("[scan-runs] ストレージにファイルがありません:", {
        fileId,
        storageKey: file.storageKey,
      });
      return c.json({ error: SCAN_FILE_NOT_FOUND }, 404);
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": contentDisposition(file.filename),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    };
    if (object.size !== undefined) {
      headers["Content-Length"] = String(object.size);
    }
    return new Response(object.data as BodyInit, { status: 200, headers });
  },
);
