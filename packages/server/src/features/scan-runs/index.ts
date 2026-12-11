import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { authRequired } from "../../middleware/auth";
import { bulkDeleteScanRunsHandler, deleteScanRunHandler } from "./delete";
import { deleteScanFileHandler } from "./delete-file";
import { downloadScanFileHandler } from "./download-file";
import { getScanRunHandler } from "./get";
import { listScanToolsHandler } from "./tools";
import { updateScanRunHandler } from "./update";
import { uploadScanFileHandler } from "./upload-file";

// 一覧と作成はドメイン配下（/api/domains/:domainId/scan-runs）に置く
export const scanRuns = new Hono<AppEnv>();

scanRuns.use("/*", authRequired);

scanRuns.get("/tools", ...listScanToolsHandler);
// /:id のルートより前に登録する
scanRuns.post("/bulk/delete", ...bulkDeleteScanRunsHandler);
scanRuns.get("/:id", ...getScanRunHandler);
scanRuns.put("/:id", ...updateScanRunHandler);
scanRuns.delete("/:id", ...deleteScanRunHandler);
scanRuns.post("/:id/files", ...uploadScanFileHandler);
scanRuns.get("/:id/files/:fileId", ...downloadScanFileHandler);
scanRuns.delete("/:id/files/:fileId", ...deleteScanFileHandler);
