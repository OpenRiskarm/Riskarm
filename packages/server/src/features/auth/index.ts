import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { authRequired, sessionRequired } from "../../middleware/auth";
import { checkAuthHandler } from "./check";
import { loginHandler } from "./login";
import { logoutHandler } from "./logout";

export const auth = new Hono<AppEnv>()
  .post("/login", ...loginHandler)
  .post("/logout", authRequired, sessionRequired, ...logoutHandler)
  .get("/check", authRequired, ...checkAuthHandler);
