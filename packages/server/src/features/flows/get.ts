import { FLOW_NOT_FOUND } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { findFlow, isVisibleTo, loadFlowResponse } from "./query";
import { flowIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getFlowHandler = factory.createHandlers(
  zValidator("param", flowIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const found = await findFlow(db, c.req.valid("param").id);
    if (!found || !isVisibleTo(found, authenticatedUser(c))) {
      return c.json({ error: FLOW_NOT_FOUND }, 404);
    }
    return c.json(await loadFlowResponse(db, found.flow, found.domain.url), 200);
  },
);
