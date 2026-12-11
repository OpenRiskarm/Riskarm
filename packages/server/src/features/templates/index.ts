import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { bulkDeleteTemplatesHandler, bulkRestoreTemplatesHandler } from "./bulk";
import { createTemplateHandler } from "./create";
import { deleteTemplateHandler, restoreTemplateHandler } from "./delete";
import { getTemplateHandler } from "./get";
import { listTemplatesHandler, templateCategoriesHandler, templateOptionsHandler } from "./list";
import { getTemplateRevisionHandler, listTemplateRevisionsHandler } from "./revisions";
import { updateTemplateHandler } from "./update";

export const templates = new Hono<AppEnv>();

templates.use("/*", authRequired);

templates.get("/", ...listTemplatesHandler);
templates.get("/options", ...templateOptionsHandler);
templates.get("/categories", ...templateCategoriesHandler);
// /:id のルートより前に登録する（後ろにすると "bulk" を id として検証して 400 になる）
templates.post("/bulk/delete", adminRequired, ...bulkDeleteTemplatesHandler);
templates.post("/bulk/restore", adminRequired, ...bulkRestoreTemplatesHandler);
templates.get("/:id", ...getTemplateHandler);
templates.post("/", ...createTemplateHandler);
templates.put("/:id", ...updateTemplateHandler);
templates.delete("/:id", adminRequired, ...deleteTemplateHandler);
templates.put("/:id/restore", adminRequired, ...restoreTemplateHandler);
templates.get("/:id/revisions", ...listTemplateRevisionsHandler);
templates.get("/:id/revisions/:version", ...getTemplateRevisionHandler);
