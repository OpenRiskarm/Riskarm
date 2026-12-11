import type { ScanRunResponse } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { findAccessibleScanRun, loadScanRun } from "./query";
import { SCAN_RUN_NOT_FOUND, scanRunIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 記録の詳細画面。削除済みのドメインの記録は管理者だけが見られる */
export const getScanRunHandler = factory.createHandlers(
  zValidator("param", scanRunIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const run =
      (await findAccessibleScanRun(db, id, authenticatedUser(c))) && (await loadScanRun(db, id));
    if (!run) {
      return c.json({ error: SCAN_RUN_NOT_FOUND }, 404);
    }
    return c.json<ScanRunResponse>(run, 200);
  },
);
