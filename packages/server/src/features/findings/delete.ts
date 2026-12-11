import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { recordRevision } from "../revisions/record";
import { FINDING_NOT_FOUND } from "./query";
import { findingIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const deleteFindingHandler = factory.createHandlers(
  zValidator("param", findingIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    // 冪等にする。存在しない場合だけ 404
    const where = eq(findings.id, id);
    const [, [deletedFinding]] = await runBatch(db, [
      recordRevision(db, {
        entity: "finding",
        where,
        next: { deleted: true },
        userId: authenticatedUser(c).id,
        now: new Date().toISOString(),
      }),
      db.update(findings).set(softDeleteSet(findings, true)).where(where).returning(),
    ]);

    if (!deletedFinding) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }
    notify(c, {
      kind: "finding.deleted",
      actor: actorName(c),
      finding: { id: deletedFinding.id, title: deletedFinding.title },
    });

    return c.json({ success: true, id: deletedFinding.id }, 200);
  },
);
