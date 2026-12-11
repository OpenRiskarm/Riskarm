import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { bulkDeleteEndpointsHandler } from "./bulk-delete";
import { deleteEndpointHandler } from "./delete";
import { getEndpointHandler } from "./get";
import { bulkRestoreEndpointsHandler, restoreEndpointHandler } from "./restore";
import { updateEndpointHandler } from "./update";

// 一覧・選択肢・作成・インポートはドメイン配下（/api/domains/:domainId/endpoints）に置く
export const endpoints = new Hono<AppEnv>();

endpoints.use("/*", authRequired);

// /:id のルートより前に登録する（後ろにすると "bulk" を id として検証して 400 になる）
endpoints.post("/bulk/delete", adminRequired, ...bulkDeleteEndpointsHandler);
endpoints.post("/bulk/restore", adminRequired, ...bulkRestoreEndpointsHandler);
endpoints.get("/:id", ...getEndpointHandler);
endpoints.put("/:id", ...updateEndpointHandler);
endpoints.delete("/:id", adminRequired, ...deleteEndpointHandler);
endpoints.put("/:id/restore", adminRequired, ...restoreEndpointHandler);
