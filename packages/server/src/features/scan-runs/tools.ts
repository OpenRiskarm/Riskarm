import { asc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, scanRuns } from "../../db/schema";

const factory = createFactory<AppEnv>();

/**
 * 入力候補。ツールは案件をまたいで使い回すので、ドメインをまたいで集める。
 * 削除済みのドメインの記録は他の API で見せないので、候補にも含めない
 */
export const listScanToolsHandler = factory.createHandlers(async (c) => {
  const rows = await c
    .get("db")
    .selectDistinct({ tool: scanRuns.tool })
    .from(scanRuns)
    .innerJoin(domains, eq(domains.id, scanRuns.domainId))
    .where(eq(domains.deleted, false))
    .orderBy(asc(scanRuns.tool));
  return c.json(
    rows.map((row) => row.tool),
    200,
  );
});
