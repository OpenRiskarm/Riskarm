import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND } from "../domains/query";
import { loadDomainReport } from "./load";
import { domainReportParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getDomainReportHandler = factory.createHandlers(
  zValidator("param", domainReportParamSchema),
  async (c) => {
    const report = await loadDomainReport(
      c.get("db"),
      authenticatedUser(c),
      c.req.valid("param").domainId,
    );
    if (!report) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    return c.json(report, 200);
  },
);
