import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND } from "../domains/query";
import { FINDING_NOT_FOUND } from "../findings/query";
import { textDownload } from "./download";
import { loadDomainReport, loadFindingReport } from "./load";
import { domainReportToMarkdown, findingReportToMarkdown } from "./markdown";
import { domainReportParamSchema, findingReportParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

// 本文の画像は、zip にまとめるクライアントが 1 枚ずつ取得する（Worker から R2 を何度も呼ばない）

export const getDomainReportMarkdownHandler = factory.createHandlers(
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
    return textDownload(domainReportToMarkdown(report), report.title, "md", "report");
  },
);

export const getFindingReportMarkdownHandler = factory.createHandlers(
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
    return textDownload(
      findingReportToMarkdown(report),
      `${report.finding.title}_${report.title}`,
      "md",
      "report",
    );
  },
);
