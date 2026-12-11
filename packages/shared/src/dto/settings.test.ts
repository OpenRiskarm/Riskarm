import { describe, expect, it } from "vitest";
import { DEFAULT_REPORT_HEADER, type ReportHeader, updateSettingsSchema } from "./settings";

const valid = {
  reportTitle: "報告書",
  notFoundPrefix: "【未検出】",
  reportAuthor: "",
  sessionTtlDays: 7,
  ...(DEFAULT_REPORT_HEADER as ReportHeader),
};

const ttlMessage = (sessionTtlDays: unknown) =>
  updateSettingsSchema.safeParse({ ...valid, sessionTtlDays }).error?.issues[0]?.message;

describe("updateSettingsSchema の sessionTtlDays", () => {
  it("空欄（NaN）には入力を求め、整数でない値には整数を求める", () => {
    expect(ttlMessage(Number.NaN)).toBe("ログインの有効期間を入力してください");
    expect(ttlMessage(1.5)).toBe("ログインの有効期間は整数で入力してください");
    expect(ttlMessage("7")).toBe("ログインの有効期間は整数で入力してください");
  });
});

describe("updateSettingsSchema の報告書のヘッダー", () => {
  const KEY = "0192f3a4-5b6c-4d7e-8f90-123456789abc.svg";
  const SIG = "A".repeat(43);
  const parse = (header: Partial<typeof valid>) =>
    updateSettingsSchema.safeParse({ ...valid, ...header });

  it("ロゴの署名付き URL は素の URL にして受け、添付以外の URL は受けない", () => {
    expect(
      parse({ reportHeaderLogo: `/api/attachments/${KEY}?exp=1&sig=${SIG}` }).data
        ?.reportHeaderLogo,
    ).toBe(`/api/attachments/${KEY}`);
    expect(parse({ reportHeaderLogo: null }).success).toBe(true);
    expect(parse({ reportHeaderLogo: "https://example.com/logo.svg" }).success).toBe(false);
  });

  it("帯の色は 16 進の色を #rrggbb にして受け、ロゴの位置と高さは 0–100 の割合だけを受ける", () => {
    expect(parse({ reportHeaderColorStart: "#0d0f1c" }).success).toBe(true);
    expect(parse({ reportHeaderColorStart: "#abc" }).data?.reportHeaderColorStart).toBe("#aabbcc");
    expect(parse({ reportHeaderColorStart: "red" }).success).toBe(false);
    expect(parse({ reportHeaderLogoX: 100 }).success).toBe(true);
    expect(parse({ reportHeaderLogoX: 100.1 }).success).toBe(false);
    expect(parse({ reportHeaderLogoHeight: 0 }).success).toBe(false);
  });
});
