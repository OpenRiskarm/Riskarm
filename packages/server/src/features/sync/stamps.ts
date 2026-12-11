import type { SyncStampsResponse } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { syncStamps, syncTestItemStamps } from "../../db/schema";
import { runBatch } from "../../shared/batch";

const factory = createFactory<AppEnv>();

/**
 * 種類ごとの変更の回数と、診断項目のドメインごとの変更の回数を返す（GET /api/sync/stamps）。同期 CLI は、前に読んだ値と違うものだけを読み直す。
 * 読むのと同じ batch で seen を 1 に戻すので、この後の最初の変更は必ず数を変える
 */
export const syncStampsHandler = factory.createHandlers(async (c) => {
  const db = c.get("db");
  const [, rows, , domainRows] = await runBatch(db, [
    db.update(syncStamps).set({ seen: true }).where(eq(syncStamps.seen, false)),
    db.select({ kind: syncStamps.kind, n: syncStamps.n }).from(syncStamps),
    db.update(syncTestItemStamps).set({ seen: true }).where(eq(syncTestItemStamps.seen, false)),
    db
      .select({ domainId: syncTestItemStamps.domainId, n: syncTestItemStamps.n })
      .from(syncTestItemStamps),
  ]);
  return c.json<SyncStampsResponse>(
    {
      stamps: Object.fromEntries(rows.map((row) => [row.kind, row.n])),
      testItemsByDomain: Object.fromEntries(domainRows.map((row) => [row.domainId, row.n])),
    },
    200,
  );
});
