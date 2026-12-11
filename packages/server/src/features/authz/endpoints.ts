import { AUTHZ_SPLIT_LINKED, splitEndpointSchema } from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authzSplitEndpoints, domains, endpoints } from "../../db/schema";
import { zValidator } from "../../shared/validator";
import { endpointIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 自分のデータと他の利用者のデータの行に分ける、または分割を解除する */
export const splitEndpointHandler = factory.createHandlers(
  zValidator("param", endpointIdParamSchema),
  zValidator("json", splitEndpointSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const { split } = c.req.valid("json");

    const [found] = await db
      .select({ domainId: endpoints.domainId })
      .from(endpoints)
      .innerJoin(domains, eq(endpoints.domainId, domains.id))
      .where(and(eq(endpoints.id, id), eq(endpoints.deleted, false), eq(domains.deleted, false)));
    if (!found) {
      return c.json({ error: "有効なエンドポイントが見つかりません" }, 404);
    }

    if (split) {
      await db.insert(authzSplitEndpoints).values({ endpointId: id }).onConflictDoNothing();
      return c.json({ endpointId: id, split }, 200);
    }

    // 確かめてから消すまでに紐づけが入らないよう、1 文で消す。
    // finding_locations は (role_id, endpoint_id) の索引で、このドメインの有効なロールとこのエンドポイントの発生箇所だけを読む
    const deleted = await db
      .delete(authzSplitEndpoints)
      .where(
        and(
          eq(authzSplitEndpoints.endpointId, id),
          sql`NOT EXISTS (
            SELECT 1 FROM finding_locations
            CROSS JOIN findings
            WHERE finding_locations.role_id IN (
              SELECT id FROM domain_roles WHERE domain_id = ${found.domainId} AND deleted = 0
            )
              AND finding_locations.endpoint_id = ${id}
              AND finding_locations.target = 'OTHER'
              AND findings.id = finding_locations.finding_id
              AND findings.deleted = 0
          )`,
        ),
      )
      .returning({ endpointId: authzSplitEndpoints.endpointId });
    if (deleted.length === 0) {
      const [stillSplit] = await db
        .select()
        .from(authzSplitEndpoints)
        .where(eq(authzSplitEndpoints.endpointId, id));
      if (stillSplit) return c.json({ error: AUTHZ_SPLIT_LINKED }, 409);
    }
    return c.json({ endpointId: id, split }, 200);
  },
);
