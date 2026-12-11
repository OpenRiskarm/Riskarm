import { type ReportLayout, reportTitleParts } from "@riskarm/shared";
import type React from "react";
import { ReportCover } from "./components/report-cover";
import type { FullReportData } from "./types";

/** 差し込んだ値の位置を知るために再計算する。server の title と違えば title をそのまま使う */
function coverTitleParts(report: FullReportData) {
  const parts = reportTitleParts(report.settings.reportTitle, report.domain);
  const rendered = parts.map((part) => part.text).join("");
  return rendered === report.title ? parts : [{ text: report.title, variable: false }];
}

const CoverFrontMatter: React.FC<{ report: FullReportData }> = ({ report }) => (
  <ReportCover
    titleParts={coverTitleParts(report)}
    author={report.config.author}
    date={report.generatedOn}
    domain={report.domain}
  />
);

/**
 * ドメインの報告書のレイアウトごとの前付け（構成の前に置くページ）。null なら前付けなし。
 * レイアウトを追加するときは shared の reportLayoutValues に値を加え、ここと server の
 * reports/markdown.ts の同じ Record に実装を加える（どちらかが漏れると型エラーになる）
 */
export const REPORT_FRONT_MATTER: Record<
  ReportLayout,
  React.FC<{ report: FullReportData }> | null
> = {
  standard: null,
  cover: CoverFrontMatter,
};
