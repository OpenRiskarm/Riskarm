import { Feasibility, RiskLevel, Severity } from "./enums";

export type { Feasibility, RiskLevel, Severity } from "./enums";

const matrix: Record<Feasibility, Record<Severity, RiskLevel>> = {
  [Feasibility.HIGH]: {
    [Severity.CRITICAL]: RiskLevel.URGENT,
    [Severity.HIGH]: RiskLevel.URGENT,
    [Severity.MEDIUM]: RiskLevel.HIGH,
    [Severity.LOW]: RiskLevel.MEDIUM,
    [Severity.OTHER]: RiskLevel.OTHER,
  },
  [Feasibility.MEDIUM]: {
    [Severity.CRITICAL]: RiskLevel.URGENT,
    [Severity.HIGH]: RiskLevel.HIGH,
    [Severity.MEDIUM]: RiskLevel.MEDIUM,
    [Severity.LOW]: RiskLevel.LOW,
    [Severity.OTHER]: RiskLevel.OTHER,
  },
  [Feasibility.LOW]: {
    [Severity.CRITICAL]: RiskLevel.HIGH,
    [Severity.HIGH]: RiskLevel.MEDIUM,
    [Severity.MEDIUM]: RiskLevel.LOW,
    [Severity.LOW]: RiskLevel.LOW,
    [Severity.OTHER]: RiskLevel.OTHER,
  },
  [Feasibility.IMPOSSIBLE]: {
    [Severity.CRITICAL]: RiskLevel.MEDIUM,
    [Severity.HIGH]: RiskLevel.LOW,
    [Severity.MEDIUM]: RiskLevel.LOW,
    [Severity.LOW]: RiskLevel.LOW,
    [Severity.OTHER]: RiskLevel.OTHER,
  },
};

/**
 * 深刻度 (Severity) と 実現可能性 (Feasibility) から 危険度 (RiskLevel) を自動算出する
 */
export function calculateRiskLevel(severity: Severity, feasibility: Feasibility): RiskLevel {
  return matrix[feasibility][severity];
}

/** 報告書の評価基準の表の行。危険度の高い順 */
export const RISK_CRITERIA: readonly { level: RiskLevel; summary: string }[] = [
  { level: "緊急", summary: "緊急性のある脆弱性が存在しているため、早急な修正が必要な状態" },
  { level: "高", summary: "危険度高の脆弱性が存在しているため、早期の修正が必要な状態" },
  { level: "中", summary: "危険度中の脆弱性が存在しているため、修正が必要な状態" },
  { level: "低", summary: "危険度低の脆弱性が存在しているため、将来的な修正が望ましい状態" },
  { level: "その他", summary: "現在脆弱性はないが、修正が望ましい項目が存在する状態" },
];
