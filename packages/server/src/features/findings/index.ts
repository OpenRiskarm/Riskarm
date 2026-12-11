import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { assignFindingHandler } from "./assign";
import { assignReviewerHandler } from "./assign-reviewer";
import {
  bulkAssignFindingsHandler,
  bulkAssignReviewerHandler,
  bulkDeleteFindingsHandler,
  bulkRestoreFindingsHandler,
} from "./bulk";
import { deleteFindingHandler } from "./delete";
import { getFindingHandler } from "./get";
import { listFindingsHandler } from "./list";
import { progressFindingHandler } from "./progress";
import { restoreFindingHandler } from "./restore";
import { getFindingRevisionHandler, listFindingRevisionsHandler } from "./revisions";
import { updateFindingHandler } from "./update";

const findings = new Hono<AppEnv>();

findings.use("/*", authRequired);

findings.get("/", ...listFindingsHandler);
// /:id のルートより前に登録する（後ろにすると "bulk" を id として検証して 400 になる）
findings.post("/bulk/delete", adminRequired, ...bulkDeleteFindingsHandler);
findings.post("/bulk/restore", adminRequired, ...bulkRestoreFindingsHandler);
findings.put("/bulk/assign", adminRequired, ...bulkAssignFindingsHandler);
findings.put("/bulk/assign-reviewer", ...bulkAssignReviewerHandler);
findings.get("/:id", ...getFindingHandler);
findings.put("/:id", ...updateFindingHandler);
findings.put("/:id/progress", ...progressFindingHandler);
findings.put("/:id/assign", ...assignFindingHandler);
findings.put("/:id/assign-reviewer", ...assignReviewerHandler);
findings.delete("/:id", adminRequired, ...deleteFindingHandler);
findings.put("/:id/restore", adminRequired, ...restoreFindingHandler);
findings.get("/:id/revisions", ...listFindingRevisionsHandler);
findings.get("/:id/revisions/:version", ...getFindingRevisionHandler);

// 作成は POST /api/domains/:domainId/findings に集約する

export { findings };
