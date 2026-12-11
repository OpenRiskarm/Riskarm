import { authzRoleLabel } from "@riskarm/shared";
import type React from "react";
import { findingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import { ReferenceList } from "../../../shared/components/reference-list";
import { StepList } from "../../../shared/components/step-list";
import { renderStepMarkdown } from "../../../shared/utils/markdown";
import type { ReportFinding } from "../types";
import { ReportAssessment } from "./report-assessment";
import { ReportHeadingLevelContext, ReportHtml, ReportSection } from "./report-ui";

/** 指摘内容を共通の評価・証跡・対策の順で描画する。未検出は評価と対策を表示しない。 */
export const FindingReportBlock: React.FC<{
  finding: ReportFinding;
  index: number;
  notFoundPrefix: string;
  headingLevel?: 2 | 3;
}> = ({ finding, index, notFoundPrefix, headingLevel = 2 }) => {
  const Heading = `h${headingLevel}` as const;
  const steps = (finding.reproductionSteps ?? []).filter((step) => step.trim() !== "");
  const remediation = finding.solutions?.trim() ? `remediation-${finding.id}` : undefined;
  return (
    <ReportHeadingLevelContext value={headingLevel === 2 ? 3 : 4}>
      <article id={`finding-${finding.id}`} className="report-finding scroll-mt-16">
        <Heading className="report-finding-title">{`${index}. ${findingDisplayTitle(finding, notFoundPrefix)}`}</Heading>
        {!finding.notFound && (
          <ReportAssessment
            risk={finding.riskLevel}
            label="危険度"
            metrics={[
              { label: "被害度", value: finding.severity },
              {
                label: "実現度",
                value: finding.feasibility === "不可" ? "無" : finding.feasibility,
              },
            ]}
            remediationTarget={remediation}
          />
        )}
        {!finding.notFound && finding.severityReason && (
          <ReportSection title="被害度の理由">
            <ReportHtml markdown={finding.severityReason} />
          </ReportSection>
        )}
        {!finding.notFound && finding.feasibilityReason && (
          <ReportSection title="実現度の理由">
            <ReportHtml markdown={finding.feasibilityReason} />
          </ReportSection>
        )}
        {finding.locations.length > 0 && (
          <ReportSection title={finding.notFound ? "調査箇所" : "発生箇所"}>
            {finding.locations.map((location) => (
              <div
                className="report-record"
                key={`${location.endpointId}-${location.parameter}-${location.role?.id ?? ""}-${location.role?.target ?? ""}`}
              >
                <strong className="report-record-method">{location.method}</strong>
                <div className="report-record-url">{`${location.origin}${location.path}`}</div>
                <dl className="report-record-fields">
                  <div>
                    <dt>パラメータ</dt>
                    <dd>{location.parameter || "—"}</dd>
                  </div>
                  {location.role && (
                    <div>
                      <dt>ロール</dt>
                      <dd>{authzRoleLabel(location.role)}</dd>
                    </div>
                  )}
                </dl>
              </div>
            ))}
          </ReportSection>
        )}
        {finding.flows.length > 0 && (
          <ReportSection title="遷移フロー">
            <ul>
              {finding.flows.map((flow) => (
                <li key={flow.id}>{flow.name}</li>
              ))}
            </ul>
          </ReportSection>
        )}
        <ReportSection title="説明">
          <ReportHtml markdown={finding.description} />
        </ReportSection>
        {steps.length > 0 && (
          <ReportSection title="再現手順">
            <StepList steps={steps} print>
              {(step) => <ReportHtml markdown={step} render={renderStepMarkdown} />}
            </StepList>
          </ReportSection>
        )}
        {!finding.notFound && remediation && (
          <ReportSection title="対策方法" id={remediation}>
            <ReportHtml markdown={finding.solutions ?? ""} />
          </ReportSection>
        )}
        {finding.otherRemarks && (
          <ReportSection title="補足">
            <ReportHtml markdown={finding.otherRemarks} />
          </ReportSection>
        )}
        {!!finding.references?.length && (
          <ReportSection title="参考文献">
            <ReferenceList references={finding.references} itemClassName="" print />
          </ReportSection>
        )}
      </article>
    </ReportHeadingLevelContext>
  );
};
