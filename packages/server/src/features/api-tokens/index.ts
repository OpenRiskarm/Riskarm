import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { authRequired, sessionRequired } from "../../middleware/auth";
import { createApiTokenHandler } from "./create";
import { deleteApiTokenHandler } from "./delete";
import { listApiTokensHandler } from "./list";

export const apiTokens = new Hono<AppEnv>();

apiTokens.use("/*", authRequired, sessionRequired);

apiTokens.get("/", ...listApiTokensHandler);
apiTokens.post("/", ...createApiTokenHandler);
apiTokens.delete("/:id", ...deleteApiTokenHandler);
