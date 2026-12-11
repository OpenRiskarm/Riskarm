import type { EndpointDetailResponse } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { ENDPOINT_NOT_FOUND, findEndpointDetail, isVisibleTo } from "./query";
import { endpointIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getEndpointHandler = factory.createHandlers(
  zValidator("param", endpointIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const detail = await findEndpointDetail(c.get("db"), id);

    if (!detail || !isVisibleTo(detail, authenticatedUser(c))) {
      return c.json({ error: ENDPOINT_NOT_FOUND }, 404);
    }
    return c.json<EndpointDetailResponse>(detail, 200);
  },
);
