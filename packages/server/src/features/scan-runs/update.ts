import { updateScanRunSchema, VERSION_CONFLICT } from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { scanRunEndpoints, scanRuns } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { findUsableEndpoints } from "../endpoints/query";
import { insertScanRunEndpoints, linkedToScanRun } from "./endpoints";
import { findAccessibleScanRun, loadScanRun } from "./query";
import { SCAN_RUN_ENDPOINT_NOT_FOUND, SCAN_RUN_NOT_FOUND, scanRunIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const updateScanRunHandler = factory.createHandlers(
  zValidator("param", scanRunIdParamSchema),
  zValidator("json", updateScanRunSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const { endpointIds, version, ...data } = stripAttachmentSignaturesInRecord(
      c.req.valid("json"),
    );

    const run = await findAccessibleScanRun(db, id, authenticatedUser(c));
    if (!run) {
      return c.json({ error: SCAN_RUN_NOT_FOUND }, 404);
    }
    if (!(await findUsableEndpoints(db, run.domainId, endpointIds, linkedToScanRun(id)))) {
      return c.json({ error: SCAN_RUN_ENDPOINT_NOT_FOUND }, 400);
    }

    const versionCondition = and(eq(scanRuns.id, id), eq(scanRuns.version, version));
    // 対象の置き換えも version 一致を条件にする。記録の UPDATE を最後に置くので、
    // 同じ batch（トランザクション）の前の2文が見る version は、この更新の成否と一致する
    const versionMatches = sql`EXISTS (SELECT 1 FROM ${scanRuns} WHERE ${versionCondition})`;
    const [, , updated] = await runBatch(db, [
      db.delete(scanRunEndpoints).where(and(eq(scanRunEndpoints.scanRunId, id), versionMatches)),
      insertScanRunEndpoints(db, id, endpointIds, versionMatches),
      db
        .update(scanRuns)
        .set({ ...data, version: version + 1 })
        .where(versionCondition)
        .returning({ id: scanRuns.id }),
    ]);

    if (updated.length === 0) {
      return c.json(VERSION_CONFLICT, 409);
    }
    return c.json(await loadScanRun(db, id), 200);
  },
);
