import type { Feasibility, RiskLevel, Severity } from "@riskarm/shared";
import type React from "react";
import { StatusLabel } from "../status-label";

interface RiskBadgeProps {
  level: RiskLevel | "未検出";
  className?: string;
}

// ドットは報告書と同じ危険度の色。文字は各テーマの背景で AA を満たす色にする
const riskColors: Record<RiskLevel | "未検出", { text: string; dot: string }> = {
  緊急: { text: "text-risk-critical-text", dot: "bg-risk-critical" },
  高: { text: "text-risk-high-text", dot: "bg-risk-high" },
  中: { text: "text-risk-medium-text", dot: "bg-risk-medium" },
  低: { text: "text-risk-low-text", dot: "bg-risk-low" },
  その他: { text: "text-risk-other-text", dot: "bg-risk-other" },
  未検出: { text: "text-text-secondary", dot: "bg-text-muted" },
};

export const RiskBadge: React.FC<RiskBadgeProps> = ({ level, className = "" }) => (
  <StatusLabel
    label={level}
    tone={riskColors[level].text}
    mark={{ dot: riskColors[level].dot }}
    className={className}
  />
);

const severityColors: Record<Severity, { text: string; dot: string }> = {
  重大: { text: "text-severity-critical-text", dot: "bg-severity-critical" },
  高: { text: "text-severity-high-text", dot: "bg-severity-high" },
  中: { text: "text-severity-medium-text", dot: "bg-severity-medium" },
  低: { text: "text-severity-low-text", dot: "bg-severity-low" },
  その他: { text: "text-severity-other-text", dot: "bg-severity-other" },
};

export const SeverityBadge: React.FC<{ value: Severity }> = ({ value }) => (
  <StatusLabel
    label={value}
    tone={severityColors[value].text}
    mark={{ dot: severityColors[value].dot }}
  />
);

const feasibilityColors: Record<Feasibility, { text: string; dot: string }> = {
  高: { text: "text-feasibility-high-text", dot: "bg-feasibility-high" },
  中: { text: "text-feasibility-medium-text", dot: "bg-feasibility-medium" },
  低: { text: "text-feasibility-low-text", dot: "bg-feasibility-low" },
  不可: { text: "text-feasibility-none-text", dot: "bg-feasibility-none" },
};

export const FeasibilityBadge: React.FC<{ value: Feasibility }> = ({ value }) => (
  <StatusLabel
    label={value}
    tone={feasibilityColors[value].text}
    mark={{ dot: feasibilityColors[value].dot }}
  />
);

/** 危険度。未検出は危険度を持たないので「未検出」と示す */
export const FindingRiskBadge: React.FC<{
  item: { notFound: boolean; riskLevel: RiskLevel };
  className?: string;
}> = ({ item, className }) => (
  <RiskBadge level={item.notFound ? "未検出" : item.riskLevel} className={className} />
);
