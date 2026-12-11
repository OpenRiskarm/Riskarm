import fontkit from "@pdf-lib/fontkit";
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addReportFooters } from "./pdf-footer";
import {
  REPORT_FOOTER_LABEL,
  REPORT_FOOTER_LABEL_FONT,
  REPORT_FOOTER_NUMBER_FONT,
} from "./pdf-footer-fonts";

/** 部分集合の書体にない文字を返す。文を変えて書体を作り直し忘れると字形が欠ける */
function missingGlyphs(fontData: string, text: string) {
  const font = fontkit.create(Uint8Array.from(atob(fontData), (char) => char.charCodeAt(0)));
  return [...text].filter((char) => !font.hasGlyphForCodePoint(char.codePointAt(0) ?? 0));
}

function contents(doc: PDFDocument, index: number) {
  const streams = doc.getPage(index).node.lookup(PDFName.of("Contents"), PDFArray);
  return streams
    .asArray()
    .map((_, i) =>
      new TextDecoder().decode(decodePDFRawStream(streams.lookup(i, PDFRawStream)).decode()),
    )
    .join("\n");
}

describe("ブラウザのバージョンによらないPDFフッター", () => {
  it("出力元の文とページ番号のすべての文字の字形が部分集合の書体にある", () => {
    expect(missingGlyphs(REPORT_FOOTER_LABEL_FONT, REPORT_FOOTER_LABEL)).toEqual([]);
    expect(missingGlyphs(REPORT_FOOTER_NUMBER_FONT, "0123456789 /")).toEqual([]);
  });

  it("縦横の用紙に文字を図形として描き、コピーと読み上げの対象から除外する", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595.28, 841.89]);
    doc.addPage([841.89, 595.28]);
    await addReportFooters(doc);
    const output = await PDFDocument.load(await doc.save());
    expect(output.getPageCount()).toBe(2);
    for (let i = 0; i < 2; i++) {
      const operators = contents(output, i);
      expect(operators).toContain("/Artifact BMC");
      expect(operators).toContain("EMC");
      // Acrobat は Artifact の文字もコピーするので、文字（Tj）として描かない
      expect(operators).not.toMatch(/ Tj|BT/);
      expect(operators).toMatch(/\nf\n/);
      // pdf-lib の appendQuadraticCurve（v）は 2 次ベジェと別の曲線になるので、3 次（c）に変換して描く
      expect(operators).not.toMatch(/ v\n/);
      // 輪郭の点がベースライン 27 の上下に収まり、ページ番号の右端が右の余白（19mm）の位置に来る
      const points = [...operators.matchAll(/^([\d. -]+) [mlc]$/gm)].flatMap(([, args]) => {
        const numbers = args.trim().split(" ").map(Number);
        return Array.from({ length: numbers.length / 2 }, (_, k) =>
          numbers.slice(k * 2, k * 2 + 2),
        );
      });
      const ys = points.map(([, y]) => y);
      expect(Math.min(...ys)).toBeGreaterThan(27 - 4);
      expect(Math.max(...ys)).toBeLessThan(27 + 12);
      const width = output.getPage(i).getWidth();
      // 数字の字形は送り幅の右端より少し内側で終わる
      const right = Math.max(...points.map(([x]) => x));
      expect(right).toBeLessThanOrEqual(width - (19 * 72) / 25.4);
      expect(right).toBeGreaterThan(width - (19 * 72) / 25.4 - 2);
      const fonts = output.getPage(i).node.Resources()?.lookup(PDFName.of("Font"), PDFDict);
      expect(fonts?.keys() ?? []).toHaveLength(0);
    }
    expect(contents(output, 1)).not.toEqual(contents(output, 0));
  });
});
