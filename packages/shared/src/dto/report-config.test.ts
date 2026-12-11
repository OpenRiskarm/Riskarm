import { describe, expect, it } from "vitest";
import {
  DEFAULT_REPORT_SECTIONS,
  REPORT_CONFIG_LIMITS,
  reportIncludesFlows,
  reportSectionsOrDefault,
  reportSectionsSchema,
} from "./report-config";

const text = { kind: "text", title: "はじめに", body: "本文", pageBreakBefore: false } as const;

describe("reportSectionsSchema", () => {
  it("組み込みのセクションを並べ替え、任意の文章をはさめる", () => {
    const sections = [
      { kind: "appendix", enabled: false, flows: true },
      text,
      { kind: "findings" },
      { kind: "summary" },
    ];
    expect(reportSectionsSchema.parse(sections)).toEqual(sections);
  });

  it.each([
    ["概要が無い", [{ kind: "findings" }, { kind: "appendix", enabled: true }]],
    [
      "指摘事項が 2 つある",
      [
        { kind: "summary" },
        { kind: "findings" },
        { kind: "findings" },
        { kind: "appendix", enabled: true },
      ],
    ],
    ["付録が無い", [{ kind: "summary" }, { kind: "findings" }]],
  ])("組み込みのセクションはちょうど 1 つずつ必要（%s）", (_, sections) => {
    expect(reportSectionsSchema.safeParse(sections).success).toBe(false);
  });

  it("任意の文章の題名は空にできない", () => {
    const sections = [...DEFAULT_REPORT_SECTIONS, { ...text, title: " " }];
    expect(reportSectionsSchema.safeParse(sections).success).toBe(false);
  });

  it("文章の合計のバイト数が上限を超える構成は保存できない", () => {
    const body = "あ".repeat(REPORT_CONFIG_LIMITS.textBody);
    const sections = [
      ...DEFAULT_REPORT_SECTIONS,
      ...Array.from({ length: 10 }, () => ({ ...text, body })),
    ];
    expect(reportSectionsSchema.safeParse(sections).success).toBe(false);
  });
});

describe("reportSectionsOrDefault", () => {
  it("遷移フローの指定が無い保存済みの構成は、遷移フローを含めない", () => {
    const sections = reportSectionsOrDefault([
      { kind: "summary" },
      { kind: "findings" },
      { kind: "appendix", enabled: true },
    ]);
    expect(sections.at(-1)).toEqual({ kind: "appendix", enabled: true, flows: false });
    expect(reportIncludesFlows(sections)).toBe(false);
    expect(reportIncludesFlows(reportSectionsOrDefault(null))).toBe(false);
  });

  it("付録を含めない構成でも、遷移フローを含める指定に従う", () => {
    const sections = reportSectionsOrDefault([
      { kind: "summary" },
      { kind: "findings" },
      { kind: "appendix", enabled: false, flows: true },
    ]);
    expect(reportIncludesFlows(sections)).toBe(true);
  });
});
