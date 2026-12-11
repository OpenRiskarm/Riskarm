import type { RiskLevel } from "@riskarm/shared";
import type React from "react";
import { ReportPageLink, RISK_FILL } from "./report-ui";

export const REPORT_RESPONSE: Record<RiskLevel, string> = {
  緊急: "早急な修正が必要",
  高: "早期の修正が必要",
  中: "修正が必要",
  低: "将来的な修正が望ましい",
  その他: "修正が望ましい",
};

/** 評価と対応の必要性を、概要・各指摘で同じグリッドに配置する。 */
export const ReportAssessment: React.FC<{
  risk: RiskLevel;
  label: string;
  metrics: readonly { label: string; value: string }[];
  footer?: string;
  remediationTarget?: string;
}> = ({ risk, label, metrics, footer, remediationTarget }) => (
  <div className={`report-assessment ${RISK_FILL[risk].replace("report-risk ", "")}`}>
    <div className="report-assessment-primary">
      <span className="report-assessment-label">{label}</span>
      <strong className="report-assessment-value">{risk}</strong>
    </div>
    <div className="report-assessment-metrics">
      {metrics.map((metric) => (
        <div className="report-assessment-metric" key={metric.label}>
          <span className="report-assessment-label">{metric.label}</span>
          <strong>{metric.value}</strong>
        </div>
      ))}
    </div>
    <div className="report-assessment-response">{REPORT_RESPONSE[risk]}</div>
    <div className="report-assessment-footer">
      {remediationTarget ? (
        <ReportPageLink target={remediationTarget}>対策方法</ReportPageLink>
      ) : (
        footer
      )}
    </div>
  </div>
);
