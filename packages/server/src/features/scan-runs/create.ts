import { scanRunInputSchema } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { scanRuns } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { findUsableEndpoints } from "../endpoints/query";
import { insertScanRunEndpoints } from "./endpoints";
import { loadScanRun } from "./query";
import { domainScanRunParamSchema, SCAN_RUN_ENDPOINT_NOT_FOUND } from "./schema";

const factory = createFactory<AppEnv>();

export const createScanRunHandler = factory.createHandlers(
  zValidator("param", domainScanRunParamSchema),
  zValidator("json", scanRunInputSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const { endpointIds, ...data } = stripAttachmentSignaturesInRecord(c.req.valid("json"));

    if (!(await findActiveDomain(db, domainId))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    if (!(await findUsableEndpoints(db, domainId, endpointIds))) {
      return c.json({ error: SCAN_RUN_ENDPOINT_NOT_FOUND }, 400);
    }

    const insertRun = db
      .insert(scanRuns)
      .values({ ...data, domainId, createdByUserId: authenticatedUser(c).id })
      .returning({ id: scanRuns.id });

    let id: number;
    if (endpointIds.length === 0) {
      [{ id }] = await insertRun;
    } else {
      // 同じ batch（トランザクション）の中なので、直前に入れた記録が id の最大値になる
      [[{ id }]] = await runBatch(db, [
        insertRun,
        insertScanRunEndpoints(db, sql`(SELECT max(${scanRuns.id}) FROM ${scanRuns})`, endpointIds),
      ]);
    }

    const created = await loadScanRun(db, id);
    if (!created) {
      throw new Error(`作成したスキャン記録 ${id} を読み直せません`);
    }
    return c.json(created, 201);
  },
);
