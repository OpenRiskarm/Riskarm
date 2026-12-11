import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { notify } from "../../shared/notifications";

const factory = createFactory<AppEnv>();

export const logoutHandler = factory.createHandlers(async (c) => {
  const user = authenticatedUser(c);

  notify(c, { kind: "auth.logout", actor: user.username });

  // トークンはクライアントが破棄する（ステートレスJWT）。返す本体は無い
  return c.body(null, 204);
});
