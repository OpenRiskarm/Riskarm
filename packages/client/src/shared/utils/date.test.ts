import { describe, expect, it } from "vitest";
import { formatDate, formatDateRange, formatDateTime } from "./date";

describe("日付と日時の書式", () => {
  it("日時の時と分を 2 桁にし、日付の部分は日付と同じ書式にする", () => {
    const dateTime = formatDateTime(new Date(2026, 0, 5, 4, 3).toISOString());
    expect(dateTime).toBe("2026/01/05 04:03");
    expect(dateTime.startsWith(formatDate("2026-01-05"))).toBe(true);
  });

  it("日付は保存した日のまま示し、タイムゾーンでずらさない", () => {
    expect(formatDate("2026-12-31")).toBe("2026/12/31");
    expect(formatDateRange("2026-09-01", null)).toBe("2026/09/01 〜 未設定");
  });
});
