import type { FindingResponse } from "@riskarm/shared";
import { eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { splitEndpointsOfOtherLocations } from "../authz/query";
import { recordRevision } from "../revisions/record";
import { FINDING_NOT_FOUND, loadFindingDetail, loadFindingResponse } from "./query";
import { findingIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const restoreFindingHandler = factory.createHandlers(
  zValidator("param", findingIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const where = eq(findings.id, id);

    // 冪等にする。存在しない場合だけ 404 で、復元済みでもエラーにしない（復元を2回押しても失敗しない）。
    // 他の利用者のデータの紐づけがあれば、同じトランザクションでエンドポイントを分割し直す
    const [, [restored]] = await runBatch(db, [
      recordRevision(db, {
        entity: "finding",
        where,
        next: { deleted: false },
        userId: currentUser.id,
        now: new Date().toISOString(),
      }),
      db
        .update(findings)
        .set(softDeleteSet(findings, false))
        .where(where)
        .returning({ id: findings.id }),
      splitEndpointsOfOtherLocations(db, sql`finding_locations.finding_id = ${id}`),
    ]);

    if (!restored) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }

    const item = await loadFindingDetail(db, id, currentUser);
    if (!item) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }
    notify(c, {
      kind: "finding.restored",
      actor: actorName(c),
      finding: { id: item.finding.id, title: item.finding.title },
    });

    return c.json<FindingResponse>(await loadFindingResponse(db, item), 200);
  },
);
