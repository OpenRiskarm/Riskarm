import { describe, expect, it } from "vitest";
import { type FindingContentFormData, formValuesToParams } from "./content-form";

const values = (overrides: Partial<FindingContentFormData> = {}): FindingContentFormData => ({
  title: "SQLインジェクション",
  notFound: false,
  severity: "高",
  feasibility: "中",
  severityReason: "",
  feasibilityReason: "",
  description: "",
  reproductionSteps: [{ value: "" }],
  solutions: "",
  otherRemarks: "",
  references: [],
  ...overrides,
});

describe("formValuesToParams", () => {
  it("手順の前後の空白と空の手順を除く", () => {
    const params = formValuesToParams(
      values({ reproductionSteps: [{ value: "  開く " }, { value: " " }, { value: "送信" }] }),
    );
    expect(params.reproductionSteps).toEqual(["開く", "送信"]);
  });

  it("手順がすべて空なら、server の既定値と同じく空の手順を 1 つ送る", () => {
    expect(formValuesToParams(values()).reproductionSteps).toEqual([""]);
    expect(formValuesToParams(values({ reproductionSteps: [] })).reproductionSteps).toEqual([""]);
  });

  it("参考文献は空の行を除いて送る", () => {
    const params = formValuesToParams(
      values({
        references: [
          { title: "", url: "", publisher: "" },
          { title: "CWE-89", url: "https://cwe.mitre.org/data/definitions/89.html", publisher: "" },
        ],
      }),
    );
    expect(params.references).toHaveLength(1);
  });

  it("未検出でも評価と理由を送る", () => {
    const params = formValuesToParams(
      values({ notFound: true, severity: "高", severityReason: "理由", solutions: "対策" }),
    );
    expect(params).toMatchObject({
      notFound: true,
      severity: "高",
      severityReason: "理由",
      solutions: "対策",
    });
  });
});
