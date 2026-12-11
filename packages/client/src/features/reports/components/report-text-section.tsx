import type { ReportTextSection as ReportTextSectionData } from "@riskarm/shared";
import type React from "react";
import { SectionHeadingLevelContext } from "../../../shared/components/section-heading";
import { ReportHtml } from "./report-ui";

/** 設定された順序と改ページの指定を保って自由記述を表示する。 */
export const ReportTextSection: React.FC<{ section: ReportTextSectionData }> = ({ section }) => (
  <section
    className={
      section.pageBreakBefore ? "report-text-section report-text-break" : "report-text-section"
    }
  >
    <h2 className="report-chapter-heading">{section.title}</h2>
    <SectionHeadingLevelContext value={3}>
      <div className="report-body">
        <ReportHtml markdown={section.body} />
      </div>
    </SectionHeadingLevelContext>
  </section>
);
