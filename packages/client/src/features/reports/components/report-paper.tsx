import type { ReportHeader } from "@riskarm/shared";
import type React from "react";
import { ReportHeaderBand } from "./report-header-band";
import { REPORT_LANDSCAPE_SCROLLER_CLASS, scrollToHorizontalCenter } from "./report-paper-size";
import { ReportTextImage } from "./report-text-image";

/** 共通ヘッダーはtheadで各印刷ページに繰り返す。既存のロゴ設定は背景色と位置を保つ。 */
export const ReportPaper: React.FC<{
  header: ReportHeader;
  children: React.ReactNode;
  landscape?: boolean;
  context?: string;
}> = ({ header, children, landscape = false, context = "脆弱性診断結果" }) => {
  const paper = (
    <div
      data-theme="light"
      className={`report-sheet report-paper ${landscape ? "report-landscape" : ""}`}
    >
      <table role="presentation" className="report-page-frame">
        <thead>
          <tr>
            <td>
              <div
                className={`report-page-header ${header.reportHeaderLogo ? "report-custom-header" : ""}`}
              >
                <div className="report-header-row">
                  {header.reportHeaderLogo ? (
                    <ReportHeaderBand header={header} className="report-custom-header-band" />
                  ) : (
                    <span className="report-wordmark">
                      <ReportTextImage text="Riskarm" />
                    </span>
                  )}
                  <ReportTextImage text={context} className="report-header-context" />
                </div>
              </div>
            </td>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="report-page-content">{children}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
  return landscape ? (
    <div ref={scrollToHorizontalCenter} className={REPORT_LANDSCAPE_SCROLLER_CLASS}>
      {paper}
    </div>
  ) : (
    paper
  );
};
