import { FLOW_NOT_FOUND } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { flows } from "../../db/schema";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { activeDomainExists } from "../domains/query";
import { findFlow, loadFlowResponse } from "./query";
import { flowIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const restoreFlowHandler = factory.createHandlers(
  zValidator("param", flowIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const [restored] = await db
      .update(flows)
      .set(softDeleteSet(flows, false))
      .where(and(eq(flows.id, id), activeDomainExists(flows.domainId)))
      .returning({ id: flows.id });
    const found = restored && (await findFlow(db, id));
    if (!found) {
      return c.json({ error: FLOW_NOT_FOUND }, 404);
    }
    return c.json(await loadFlowResponse(db, found.flow, found.domain.url), 200);
  },
);
