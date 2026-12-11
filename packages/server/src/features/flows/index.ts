import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { bulkDeleteFlowsHandler, bulkRestoreFlowsHandler } from "./bulk";
import { deleteFlowHandler } from "./delete";
import { getFlowHandler } from "./get";
import { restoreFlowHandler } from "./restore";
import { updateFlowHandler } from "./update";

// 一覧と作成はドメイン配下（/api/domains/:domainId/flows）に置く
export const flows = new Hono<AppEnv>();

flows.use("/*", authRequired);

// /:id のルートより前に登録する（後ろにすると "bulk" を id として検証して 400 になる）
flows.post("/bulk/delete", adminRequired, ...bulkDeleteFlowsHandler);
flows.post("/bulk/restore", adminRequired, ...bulkRestoreFlowsHandler);
flows.get("/:id", ...getFlowHandler);
flows.put("/:id", ...updateFlowHandler);
flows.delete("/:id", adminRequired, ...deleteFlowHandler);
flows.put("/:id/restore", adminRequired, ...restoreFlowHandler);
