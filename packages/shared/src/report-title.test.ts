import { describe, expect, it } from "vitest";
import { renderReportTitle, reportTitleParts } from "./report-title";

describe("renderReportTitle", () => {
  it("replaces domain placeholders correctly", () => {
    const template = "診断書_{{domain.name}}_{{domain.url}}_{{domain.id}}";
    const rendered = renderReportTitle(template, {
      id: 10,
      name: "TargetApp",
      url: "https://target.test",
    });
    expect(rendered).toBe("診断書_TargetApp_https://target.test_10");
  });

  it("前後の空白を許容する", () => {
    const template = "期間: {{ domain.startDate }} 〜 {{ domain.endDate }}";
    const rendered = renderReportTitle(template, {
      startDate: "2026-09-01",
      endDate: "2026-09-15",
    });
    expect(rendered).toBe("期間: 2026-09-01 〜 2026-09-15");
  });

  it("safely replaces unknown keys with empty string", () => {
    const template = "テスト_{{domain.unknown}}_{{domain.name}}";
    const rendered = renderReportTitle(template, { name: "App" });
    expect(rendered).toBe("テスト__App");
  });

  it("差し込めるのは公開キーだけ（継承プロパティや内部列を出さない）", () => {
    const row = { name: "App", deleted: true, createdAt: "2026-01-01T00:00:00Z" };
    const rendered = renderReportTitle(
      "{{domain.constructor}}|{{domain.deleted}}|{{domain.createdAt}}|{{domain.name}}",
      row,
    );
    expect(rendered).toBe("|||App");
  });
});

describe("reportTitleParts", () => {
  it("差し込んだ値を固定の文字と別の部分にし、空の部分を除く", () => {
    expect(
      reportTitleParts("脆弱性診断結果 {{domain.name}}{{domain.url}}", { name: "HACK STYLING" }),
    ).toEqual([
      { text: "脆弱性診断結果 ", variable: false },
      { text: "HACK STYLING", variable: true },
    ]);
  });
});
