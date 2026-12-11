import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";
import { parseDelimitedText } from "./csv-parser";

describe("toCsv", () => {
  it("カンマ・改行・二重引用符を含む値を引用し、読み戻すと元の値になる", () => {
    const rows = [
      ["名称", "備考"],
      ['a,"b"', "1行目\n2行目"],
    ];
    const csv = toCsv(rows);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(parseDelimitedText(csv).map((record) => record.fields)).toEqual(rows);
  });

  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])(
    "表計算ソフトが数式と読む値 %j の先頭に ' を付ける",
    (value) => {
      expect(toCsv([[value]]).replace(/^"/, "")).toMatch(/^'/);
    },
  );
});
