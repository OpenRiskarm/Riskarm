import { describe, expect, it } from "vitest";
import { Feasibility, feasibilityValues, RiskLevel, Severity, severityValues } from "./enums";
import { calculateRiskLevel } from "./risk-matrix";

describe("calculateRiskLevel", () => {
  const expectedMatrix: Record<Feasibility, Record<Severity, RiskLevel>> = {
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

  for (const feasibility of feasibilityValues) {
    for (const severity of severityValues) {
      const expected = expectedMatrix[feasibility][severity];
      it(`実現可能性: ${feasibility} × 深刻度: ${severity} => 危険度: ${expected}`, () => {
        expect(calculateRiskLevel(severity, feasibility)).toBe(expected);
      });
    }
  }
});
