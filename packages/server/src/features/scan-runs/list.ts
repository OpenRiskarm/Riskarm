import { listScanRunsQuerySchema } from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { scanRuns } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { linkedToEndpoint, loadScanRuns } from "./query";
import { domainScanRunParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

// shortcut: ページングなし。1ドメインの記録が数百件を超えるようならページング一覧にする
export const listScanRunsHandler = factory.createHandlers(
  zValidator("param", domainScanRunParamSchema),
  zValidator("query", listScanRunsQuerySchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { endpointId } = c.req.valid("query");

    if (!(await findReadableDomain(db, domainId, authenticatedUser(c)))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    const where =
      endpointId === undefined
        ? eq(scanRuns.domainId, domainId)
        : // 単項の + でドメインの索引を使わせず、endpoint_id の索引から記録を引く。
          // 付けないとドメインの記録をすべて読んでから条件を判定する
          and(sql`+${scanRuns.domainId} = ${domainId}`, linkedToEndpoint(endpointId));
    return c.json(await loadScanRuns(db, where), 200);
  },
);
