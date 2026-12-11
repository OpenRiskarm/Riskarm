import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { FINDING_NOT_FOUND } from "../findings/query";
import { loadFindingReport } from "./load";
import { findingReportParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getFindingReportHandler = factory.createHandlers(
  zValidator("param", findingReportParamSchema),
  async (c) => {
    const report = await loadFindingReport(
      c.get("db"),
      authenticatedUser(c),
      c.req.valid("param").findingId,
    );
    if (!report) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }
    return c.json(report, 200);
  },
);
