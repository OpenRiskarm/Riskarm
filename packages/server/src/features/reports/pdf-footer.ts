import fontkit, { type Font } from "@pdf-lib/fontkit";
import {
  appendBezierCurve,
  beginMarkedContent,
  closePath,
  endMarkedContent,
  fill,
  lineTo,
  moveTo,
  type PDFDocument,
  type PDFOperator,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  setFillingRgbColor,
} from "pdf-lib";
import {
  REPORT_FOOTER_LABEL,
  REPORT_FOOTER_LABEL_FONT,
  REPORT_FOOTER_NUMBER_FONT,
} from "./pdf-footer-fonts";

const decode = (data: string) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
const labelFont = fontkit.create(decode(REPORT_FOOTER_LABEL_FONT));
const numberFont = fontkit.create(decode(REPORT_FOOTER_NUMBER_FONT));
const LEFT_MARGIN = (19 * 72) / 25.4;
const FONT_SIZE = 11.5;
const BASELINE = 27;
const GRAY = 97 / 255;

function textWidth(font: Font, text: string): number {
  const run = font.layout(text);
  return (
    (run.positions.reduce((sum, position) => sum + position.xAdvance, 0) * FONT_SIZE) /
    font.unitsPerEm
  );
}

/** 文字を glyph の輪郭で塗る。文字として埋め込まないので、どのビューアーでも選択・コピーの対象にならない */
function drawOutlinedText(page: PDFPage, font: Font, text: string, x: number): void {
  const scale = FONT_SIZE / font.unitsPerEm;
  const run = font.layout(text);
  const operators: PDFOperator[] = [];
  let cursor = x;
  for (const [index, glyph] of run.glyphs.entries()) {
    const position = run.positions[index];
    const originX = cursor + position.xOffset * scale;
    const originY = BASELINE + position.yOffset * scale;
    const at = (gx: number, gy: number) => [originX + gx * scale, originY + gy * scale] as const;
    // 2 次ベジェを 3 次に変換するため、現在点と輪郭の始点を glyph の座標で覚える
    let current = [0, 0];
    let start = [0, 0];
    // fontkit の Path.toFunction は ctx の moveTo などを順に呼ぶので、PDF の演算子に置き換える
    glyph.path.toFunction()({
      moveTo: (gx: number, gy: number) => {
        current = start = [gx, gy];
        operators.push(moveTo(...at(gx, gy)));
      },
      lineTo: (gx: number, gy: number) => {
        current = [gx, gy];
        operators.push(lineTo(...at(gx, gy)));
      },
      // pdf-lib の appendQuadraticCurve は v 演算子（1 つ目の制御点が現在点の 3 次ベジェ）で、2 次ベジェと形が変わる
      quadraticCurveTo: (cx: number, cy: number, gx: number, gy: number) => {
        const [px, py] = current;
        operators.push(
          appendBezierCurve(
            ...at(px + ((cx - px) * 2) / 3, py + ((cy - py) * 2) / 3),
            ...at(gx + ((cx - gx) * 2) / 3, gy + ((cy - gy) * 2) / 3),
            ...at(gx, gy),
          ),
        );
        current = [gx, gy];
      },
      bezierCurveTo: (ax: number, ay: number, bx: number, by: number, gx: number, gy: number) => {
        current = [gx, gy];
        operators.push(appendBezierCurve(...at(ax, ay), ...at(bx, by), ...at(gx, gy)));
      },
      closePath: () => {
        current = start;
        operators.push(closePath());
      },
    });
    cursor += position.xAdvance * scale;
  }
  page.pushOperators(pushGraphicsState(), setFillingRgbColor(GRAY, GRAY, GRAY), ...operators);
  page.pushOperators(fill(), popGraphicsState());
}

/**
 * ブラウザの印刷機能によらず、同じ日本語書体で出力元と物理ページ番号を描画する。
 * 横向きページの座標変換前に呼ぶ。ページ・参照先・本文の構造は保持する。
 * @example await addReportFooters(document)
 */
export async function addReportFooters(doc: PDFDocument): Promise<void> {
  const pages = doc.getPages();
  for (const [index, page] of pages.entries()) {
    const number = `${String(index + 1).padStart(2, "0")} / ${String(pages.length).padStart(2, "0")}`;
    // Repeated page furniture must not join the tagged document's reading order.
    page.pushOperators(beginMarkedContent("Artifact"));
    drawOutlinedText(page, labelFont, REPORT_FOOTER_LABEL, LEFT_MARGIN);
    drawOutlinedText(
      page,
      numberFont,
      number,
      page.getWidth() - LEFT_MARGIN - textWidth(numberFont, number),
    );
    page.pushOperators(endMarkedContent());
  }
}
