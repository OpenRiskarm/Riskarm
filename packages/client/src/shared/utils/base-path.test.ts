import { describe, expect, it } from "vitest";
import { withoutBasePath } from "./base-path";

describe("withoutBasePath", () => {
  it("base の下のパスから base を除く", () => {
    expect(withoutBasePath("/Riskarm/findings/1", "/Riskarm")).toBe("/findings/1");
    expect(withoutBasePath("/Riskarm", "/Riskarm")).toBe("/");
  });

  it("base で始まる別の名前のパスと、base がないときは変えない", () => {
    expect(withoutBasePath("/RiskarmX/findings", "/Riskarm")).toBe("/RiskarmX/findings");
    expect(withoutBasePath("/findings/1", "")).toBe("/findings/1");
  });
});
