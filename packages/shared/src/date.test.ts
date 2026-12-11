import { describe, expect, it } from "vitest";
import { formatJapaneseDate, todayInTokyo } from "./date";

describe("todayInTokyo", () => {
  it("YYYY-MM-DD を返す", () => {
    expect(todayInTokyo()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("UTC では前日になる時刻でも JST の日付を返す", () => {
    // 2026-09-21 00:30 JST = 2026-09-20 15:30 UTC
    expect(todayInTokyo(new Date("2026-09-20T15:30:00Z"))).toBe("2026-09-21");
  });
});

describe("formatJapaneseDate", () => {
  it.each([
    ["2026-09-01", "2026年9月1日"],
    ["2026-12-31T23:00:00Z", "2026年12月31日"],
    ["", ""],
    [null, ""],
  ])("%s → %s", (value, expected) => {
    expect(formatJapaneseDate(value)).toBe(expected);
  });
});
