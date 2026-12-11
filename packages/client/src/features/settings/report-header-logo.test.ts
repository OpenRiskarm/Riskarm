import { describe, expect, it } from "vitest";
import { REPORT_HEADER_ASPECT } from "../reports/components/report-header-band";
import {
  fitLogoInBand,
  keepLogoMinHeight,
  logoCrop,
  logoPlacementRange,
  MIN_LOGO_HEIGHT_PERCENT,
} from "./report-header-logo";

describe("logoCrop", () => {
  it("ロゴの高さと縦横比から、帯に対する幅の割合を求める", () => {
    const crop = logoCrop({ x: 10, y: 20, height: 50 }, REPORT_HEADER_ASPECT);
    expect(crop).toEqual({ unit: "%", x: 10, y: 20, width: 50, height: 50 });
  });
});

describe("fitLogoInBand", () => {
  it("帯に収まる位置はそのまま返す", () => {
    expect(fitLogoInBand({ x: 3, y: 20, height: 60 }, 2)).toEqual({ x: 3, y: 20, height: 60 });
  });

  it("右と下にはみ出すロゴは帯の中に寄せる", () => {
    const aspect = REPORT_HEADER_ASPECT / 2; // 高さ 60% のとき幅 30%
    expect(fitLogoInBand({ x: 90, y: 80, height: 60 }, aspect)).toEqual({
      x: 70,
      y: 40,
      height: 60,
    });
  });

  it("帯より横に長いロゴは帯の幅に合わせて高さを縮める", () => {
    const aspect = REPORT_HEADER_ASPECT * 4; // 高さ 25% で幅 100%
    expect(fitLogoInBand({ x: 50, y: 0, height: 60 }, aspect)).toEqual({ x: 0, y: 0, height: 25 });
  });
});

describe("keepLogoMinHeight", () => {
  const aspect = REPORT_HEADER_ASPECT; // 幅と高さの割合が同じ
  const previous = { x: 40, y: 40, height: 20 };

  it("下限以上に縮めた位置はそのまま返す", () => {
    const next = { x: 40, y: 40, height: 10 };
    expect(keepLogoMinHeight(previous, next, aspect)).toBe(next);
  });

  it("右下の角で下限より小さくしたときは、左上を動かさずに下限で止める", () => {
    expect(keepLogoMinHeight(previous, { x: 40, y: 40, height: 2 }, aspect)).toEqual({
      x: 40,
      y: 40,
      height: MIN_LOGO_HEIGHT_PERCENT,
    });
  });

  it("左上の角で下限より小さくしたときは、右下を動かさずに下限で止める", () => {
    const placed = keepLogoMinHeight(previous, { x: 58, y: 58, height: 2 }, aspect);
    expect(placed.height).toBe(MIN_LOGO_HEIGHT_PERCENT);
    expect(placed.x + placed.height).toBeCloseTo(60);
    expect(placed.y + placed.height).toBeCloseTo(60);
  });

  it("すでに下限より低いロゴは、その高さより小さくしない", () => {
    const low = { x: 40, y: 40, height: 4 };
    expect(keepLogoMinHeight(low, { x: 40, y: 40, height: 2 }, aspect)).toEqual(low);
    // 動かすだけ（高さが変わらない）なら止めない
    const moved = { x: 50, y: 30, height: 4 };
    expect(keepLogoMinHeight(low, moved, aspect)).toBe(moved);
  });
});

describe("logoPlacementRange", () => {
  it("高さの下限は、左上を動かさずに広げられる大きさを超えない", () => {
    expect(logoPlacementRange({ x: 0, y: 95, height: 5 }, 2).height).toEqual({
      min: 5,
      max: 5,
    });
  });
});
