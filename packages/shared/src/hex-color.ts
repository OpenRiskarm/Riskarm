/**
 * 入力した 16 進の色を、色の欄と保存に使う形（# 付きの 6 桁の小文字）にする。
 * # の有無、3 桁の短い形、前後の空白、全角の文字を受け付ける。16 進の色として解釈できない値は null
 */
export function parseHexColor(text: string): string | null {
  const hex = text.normalize("NFKC").trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`;
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${[...hex].map((digit) => digit + digit).join("")}`;
  return null;
}
