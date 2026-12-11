import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { authRequired } from "../../middleware/auth";
import { getDomainReportHandler } from "./domain-report";
import { getFindingReportHandler } from "./finding-report";
import { getDomainReportMarkdownHandler, getFindingReportMarkdownHandler } from "./report-markdown";
import {
  getDomainReportPdfHandler,
  getFindingReportPdfHandler,
  getVulnerabilityListPdfHandler,
} from "./report-pdf";
import {
  getVulnerabilityListCsvHandler,
  getVulnerabilityListHandler,
  getVulnerabilityListMarkdownHandler,
} from "./vulnerability-list";

export const reports = new Hono<AppEnv>();

reports.use("/*", authRequired);

reports.get("/domains/:domainId", ...getDomainReportHandler);
reports.get("/domains/:domainId/pdf", ...getDomainReportPdfHandler);
reports.get("/domains/:domainId/markdown", ...getDomainReportMarkdownHandler);
reports.get("/domains/:domainId/vulnerabilities", ...getVulnerabilityListHandler);
reports.get("/domains/:domainId/vulnerabilities/pdf", ...getVulnerabilityListPdfHandler);
reports.get("/domains/:domainId/vulnerabilities/csv", ...getVulnerabilityListCsvHandler);
reports.get("/domains/:domainId/vulnerabilities/markdown", ...getVulnerabilityListMarkdownHandler);
reports.get("/findings/:findingId", ...getFindingReportHandler);
reports.get("/findings/:findingId/pdf", ...getFindingReportPdfHandler);
reports.get("/findings/:findingId/markdown", ...getFindingReportMarkdownHandler);
