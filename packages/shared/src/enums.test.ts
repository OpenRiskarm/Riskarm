import { describe, expect, it } from "vitest";
import {
  Feasibility,
  FindingStatus,
  feasibilityValues,
  findingStatusValues,
  RiskLevel,
  riskLevelValues,
  Severity,
  severityValues,
} from "./enums";

describe("enums", () => {
  it("FindingStatus has correct values and array", () => {
    expect(FindingStatus).toEqual({
      NOT_STARTED: "NOT_STARTED",
      WIP: "WIP",
      COMPLETED: "COMPLETED",
      REVIEWED: "REVIEWED",
    });
    expect(findingStatusValues).toEqual(["NOT_STARTED", "WIP", "COMPLETED", "REVIEWED"]);
  });

  it("Severity has correct values and array", () => {
    expect(Severity).toEqual({
      CRITICAL: "重大",
      HIGH: "高",
      MEDIUM: "中",
      LOW: "低",
      OTHER: "その他",
    });
    expect(severityValues).toEqual(["重大", "高", "中", "低", "その他"]);
  });

  it("Feasibility has correct values and array", () => {
    expect(Feasibility).toEqual({
      HIGH: "高",
      MEDIUM: "中",
      LOW: "低",
      IMPOSSIBLE: "不可",
    });
    expect(feasibilityValues).toEqual(["高", "中", "低", "不可"]);
  });

  it("RiskLevel has correct values and array", () => {
    expect(RiskLevel).toEqual({
      URGENT: "緊急",
      HIGH: "高",
      MEDIUM: "中",
      LOW: "低",
      OTHER: "その他",
    });
    expect(riskLevelValues).toEqual(["緊急", "高", "中", "低", "その他"]);
  });
});
