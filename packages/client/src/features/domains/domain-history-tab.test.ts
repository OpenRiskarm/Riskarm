import { describe, expect, it } from "vitest";
import { sectionsText } from "./pages/domain-history-tab";

describe("sectionsText", () => {
  it("付録の行に、含めるかと遷移フローを含めるかを書く", () => {
    const text = (enabled: boolean, flows: boolean) =>
      sectionsText([
        { kind: "summary" },
        { kind: "findings" },
        { kind: "appendix", enabled, flows },
      ])
        .split("\n\n")
        .at(-1);
    expect(text(true, false)).toBe("■ 付録");
    expect(text(false, true)).toBe("■ 付録（含めない）（遷移フローを含める）");
  });
});
