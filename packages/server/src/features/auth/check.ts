import type { AuthUser } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";

const factory = createFactory<AppEnv>();

export const checkAuthHandler = factory.createHandlers(async (c) => {
  const user = authenticatedUser(c);
  const response: AuthUser = {
    id: user.id,
    username: user.username,
    isAdmin: user.isAdmin,
  };

  return c.json(response, 200);
});
