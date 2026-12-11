import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { authRequired } from "../../middleware/auth";
import { bulkDeleteCredentialsHandler, deleteCredentialHandler } from "./delete";
import { updateCredentialHandler } from "./update";

// 一覧と作成はドメイン配下（/api/domains/:domainId/credentials）に置く
export const credentials = new Hono<AppEnv>();

credentials.use("/*", authRequired);

// /:id のルートより前に登録する
credentials.post("/bulk/delete", ...bulkDeleteCredentialsHandler);
credentials.put("/:id", ...updateCredentialHandler);
credentials.delete("/:id", ...deleteCredentialHandler);
