import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { bulkDeletePerspectivesHandler, bulkRestorePerspectivesHandler } from "./bulk";
import { createPerspectiveHandler } from "./create";
import { deletePerspectiveHandler } from "./delete";
import { exportPerspectivesHandler } from "./export";
import { getPerspectiveHandler } from "./get";
import { importPerspectivesHandler } from "./import";
import {
  listPerspectivesHandler,
  perspectiveCategoriesHandler,
  perspectiveOptionsHandler,
} from "./list";
import { restorePerspectiveHandler } from "./restore";
import { updatePerspectiveHandler } from "./update";

export const perspectives = new Hono<AppEnv>();

perspectives.use("/*", authRequired);

perspectives.get("/", ...listPerspectivesHandler);
perspectives.get("/options", ...perspectiveOptionsHandler);
perspectives.get("/categories", ...perspectiveCategoriesHandler);
perspectives.get("/export", adminRequired, ...exportPerspectivesHandler);
perspectives.post("/import", adminRequired, ...importPerspectivesHandler);
// /:id のルートより前に登録する（後ろにすると "bulk" を id として検証して 400 になる）
perspectives.post("/bulk/delete", adminRequired, ...bulkDeletePerspectivesHandler);
perspectives.post("/bulk/restore", adminRequired, ...bulkRestorePerspectivesHandler);
perspectives.get("/:id", ...getPerspectiveHandler);
perspectives.post("/", ...createPerspectiveHandler);
perspectives.put("/:id", ...updatePerspectiveHandler);
perspectives.delete("/:id", adminRequired, ...deletePerspectiveHandler);
perspectives.put("/:id/restore", adminRequired, ...restorePerspectiveHandler);
