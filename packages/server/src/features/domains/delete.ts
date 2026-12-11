import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { recordRevision } from "../revisions/record";
import { DOMAIN_NOT_FOUND, domainResponseColumns } from "./query";
import { domainIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const deleteDomainHandler = factory.createHandlers(
  zValidator("param", domainIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    // 冪等にする。存在しない場合だけ 404
    const where = eq(domains.id, id);
    const [, [deletedDomain]] = await runBatch(db, [
      recordRevision(db, {
        entity: "domain",
        where,
        next: { deleted: true },
        userId: authenticatedUser(c).id,
        now: new Date().toISOString(),
      }),
      db
        .update(domains)
        .set(softDeleteSet(domains, true))
        .where(where)
        .returning(domainResponseColumns),
    ]);

    if (!deletedDomain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    notify(c, {
      kind: "domain.deleted",
      actor: actorName(c),
      domain: { id: deletedDomain.id, name: deletedDomain.name },
    });

    return c.json({ success: true, id: deletedDomain.id }, 200);
  },
);
