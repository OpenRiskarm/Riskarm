import type { PercentCrop } from "react-image-crop";
import { REPORT_HEADER_ASPECT } from "../reports/components/report-header-band";

/** 帯に対するロゴの左端・上端・高さ（%） */
export type LogoPlacement = { x: number; y: number; height: number };

const widthPercent = (height: number, logoAspect: number) =>
  (height * logoAspect) / REPORT_HEADER_ASPECT;

/** ロゴの位置を ReactCrop の選択範囲にする。幅はロゴの縦横比から求める */
export const logoCrop = ({ x, y, height }: LogoPlacement, logoAspect: number): PercentCrop => ({
  unit: "%",
  x,
  y,
  width: widthPercent(height, logoAspect),
  height,
});

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);

/** 縦横比の違うロゴに差し替えて帯からはみ出す位置を、帯の中に収める */
export function fitLogoInBand(placement: LogoPlacement, logoAspect: number): LogoPlacement {
  const height = Math.min(placement.height, 100, (100 * REPORT_HEADER_ASPECT) / logoAspect);
  return {
    x: clamp(placement.x, 100 - widthPercent(height, logoAspect)),
    y: clamp(placement.y, 100 - height),
    height,
  };
}

/** 高さの下限（%）。報告書の紙面の帯（高さ 95px）の上の 8px にあたる。小さすぎると選択範囲をつかめず、保存もできない */
export const MIN_LOGO_HEIGHT_PERCENT = (8 / 95) * 100;

/** ReactCrop が % と px の変換で生む誤差を、動かなかった辺とみなす幅（%） */
const UNMOVED_EDGE_TOLERANCE = 0.01;

/**
 * ドラッグやキー操作で縮めたロゴを、高さの下限（すでに下限より低いロゴはその高さ）で止める。
 * 縮めた角の反対側の辺（動かなかった辺）は動かさない
 */
export function keepLogoMinHeight(
  previous: LogoPlacement,
  next: LogoPlacement,
  logoAspect: number,
): LogoPlacement {
  const floor = Math.min(MIN_LOGO_HEIGHT_PERCENT, previous.height);
  if (next.height >= floor) return next;
  const unmoved = (key: "x" | "y") => Math.abs(next[key] - previous[key]) < UNMOVED_EDGE_TOLERANCE;
  return {
    x: unmoved("x") ? next.x : next.x - widthPercent(floor - next.height, logoAspect),
    y: unmoved("y") ? next.y : next.y - (floor - next.height),
    height: floor,
  };
}

/**
 * 数値欄で選べる範囲。ドラッグと同じく、ほかの値を動かさずにロゴが帯からはみ出さない範囲にする。
 * 高さは MIN_LOGO_HEIGHT_PERCENT から、左上を動かさずに広げられる大きさまで。
 * 縦横比が分からない（読み込みの前）ときは幅を 0 として扱う
 */
export function logoPlacementRange(
  { x, y, height }: LogoPlacement,
  logoAspect: number | null,
): Record<keyof LogoPlacement, { min: number; max: number }> {
  const maxHeight = Math.min(
    100 - y,
    logoAspect === null ? 100 : ((100 - x) * REPORT_HEADER_ASPECT) / logoAspect,
  );
  return {
    x: { min: 0, max: 100 - (logoAspect === null ? 0 : widthPercent(height, logoAspect)) },
    y: { min: 0, max: 100 - height },
    // 帯の下端や右端の近くに置いたロゴは下限まで広げられないので、そのときは広げられる大きさを下限にする
    height: { min: Math.min(MIN_LOGO_HEIGHT_PERCENT, maxHeight), max: maxHeight },
  };
}

/** 数値欄で変えた 1 つの値を、logoPlacementRange の範囲に収める。ほかの値は動かさない */
export function limitLogoPlacement(
  placement: LogoPlacement,
  key: keyof LogoPlacement,
  value: number,
  logoAspect: number | null,
): LogoPlacement {
  const { min, max } = logoPlacementRange(placement, logoAspect)[key];
  return { ...placement, [key]: Math.min(Math.max(value, min), max) };
}
