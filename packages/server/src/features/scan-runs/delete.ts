import { type BulkDeleteResponse, bulkIdsSchema } from "@riskarm/shared";
import { and, eq, inArray } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { scanRunFiles, scanRuns } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { sortedIds } from "../../shared/bulk-soft-delete";
import { eqWithoutIndex } from "../../shared/index-hints";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { activeDomainExists } from "../domains/query";
import { canDelete, deleteStoredFiles, findAccessibleScanRun } from "./query";
import { SCAN_RUN_FORBIDDEN, SCAN_RUN_NOT_FOUND, scanRunIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 物理削除する。ファイルの行は CASCADE で消え、R2 のオブジェクトは行の削除後に消す */
export const deleteScanRunHandler = factory.createHandlers(
  zValidator("param", scanRunIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const run = await findAccessibleScanRun(db, id, authenticatedUser(c));
    if (!run) {
      return c.json({ error: SCAN_RUN_NOT_FOUND }, 404);
    }
    if (!canDelete(run, authenticatedUser(c))) {
      return c.json({ error: SCAN_RUN_FORBIDDEN }, 403);
    }

    const [files] = await runBatch(db, [
      db
        .delete(scanRunFiles)
        .where(eq(scanRunFiles.scanRunId, id))
        .returning({ storageKey: scanRunFiles.storageKey }),
      db.delete(scanRuns).where(eq(scanRuns.id, id)),
    ]);
    await deleteStoredFiles(
      c.get("storage"),
      files.map((file) => file.storageKey),
    );
    return c.json({ success: true, id }, 200);
  },
);

/**
 * 一括の物理削除。単体と同じく、管理者以外は削除されていないドメインの自分が作成した記録だけを削除する。
 * ファイルの行も同じ条件で同じ batch に入れて削除し、R2 のオブジェクトは行の削除後にまとめて消す
 */
export const bulkDeleteScanRunsHandler = factory.createHandlers(
  zValidator("json", bulkIdsSchema),
  async (c) => {
    const db = c.get("db");
    const { ids } = c.req.valid("json");
    const user = authenticatedUser(c);
    const target = and(
      inJsonArray(scanRuns.id, ids),
      user.isAdmin
        ? undefined
        : // 主キーで引かせるので、作成者の索引は使わせない
          and(
            eqWithoutIndex(scanRuns.createdByUserId, user.id),
            activeDomainExists(scanRuns.domainId),
          ),
    );

    const [files, deleted] = await runBatch(db, [
      db
        .delete(scanRunFiles)
        .where(
          inArray(
            scanRunFiles.scanRunId,
            db.select({ id: scanRuns.id }).from(scanRuns).where(target),
          ),
        )
        .returning({ storageKey: scanRunFiles.storageKey }),
      db.delete(scanRuns).where(target).returning({ id: scanRuns.id }),
    ]);
    await deleteStoredFiles(
      c.get("storage"),
      files.map((file) => file.storageKey),
    );
    return c.json<BulkDeleteResponse>({ deletedIds: sortedIds(deleted) }, 200);
  },
);
