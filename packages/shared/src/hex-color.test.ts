import { describe, expect, it } from "vitest";
import { parseHexColor } from "./hex-color";

describe("parseHexColor", () => {
  it("6 桁と 3 桁の 16 進の値を # 付きの 6 桁の小文字にする", () => {
    expect(parseHexColor("#0D0F1C")).toBe("#0d0f1c");
    expect(parseHexColor("293056")).toBe("#293056");
    expect(parseHexColor("#abc")).toBe("#aabbcc");
  });

  it("前後の空白と全角の文字を受け付ける", () => {
    expect(parseHexColor("  #0d0f1c\n")).toBe("#0d0f1c");
    expect(parseHexColor("＃ＡＢＣ１２３")).toBe("#abc123");
  });

  it("16 進の色として解釈できない値は null を返す", () => {
    for (const text of ["", "#", "red", "#12345", "#1234567", "#ggg000", "rgb(0,0,0)"]) {
      expect(parseHexColor(text)).toBeNull();
    }
  });
});
