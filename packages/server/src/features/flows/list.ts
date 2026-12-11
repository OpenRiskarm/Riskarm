import { type FlowListItem, listFlowsQuerySchema } from "@riskarm/shared";
import { and, asc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { flows } from "../../db/schema";
import { authenticatedUser, deletedListAdminOnly } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { domainFlowParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

// shortcut: ページングなし。1ドメインの遷移フローは数十件の想定
export const listFlowsHandler = factory.createHandlers(
  zValidator("param", domainFlowParamSchema),
  zValidator("query", listFlowsQuerySchema),
  deletedListAdminOnly("遷移フロー", "include"),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { deleted } = c.req.valid("query");

    if (!(await findReadableDomain(db, domainId, authenticatedUser(c)))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    const rows = await db
      .select({
        id: flows.id,
        domainId: flows.domainId,
        name: flows.name,
        version: flows.version,
        deleted: flows.deleted,
        deletedAt: flows.deletedAt,
        createdAt: flows.createdAt,
        updatedAt: flows.updatedAt,
      })
      .from(flows)
      .where(
        and(
          eq(flows.domainId, domainId),
          deleted === "include" ? undefined : eq(flows.deleted, false),
        ),
      )
      .orderBy(asc(flows.id));
    return c.json<FlowListItem[]>(rows, 200);
  },
);
