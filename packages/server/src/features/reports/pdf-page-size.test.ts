import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFNumber,
  PDFRawStream,
  PDFString,
  rgb,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { A4_PORTRAIT, normalizeToA4 } from "./pdf-page-size";

/** Chrome（Skia）が A4 縦・A4 横で出力する大きさ */
const CHROME_PORTRAIT: [number, number] = [594.96, 841.92];
const CHROME_LANDSCAPE: [number, number] = [841.92, 594.96];

async function chromeLikePdf(): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  doc.addPage(CHROME_PORTRAIT);
  const landscape = doc.addPage(CHROME_LANDSCAPE);
  // 横の紙面の左下の角に目印を描き、リンクを置く
  landscape.drawRectangle({ x: 0, y: 0, width: 10, height: 10, color: rgb(1, 0, 0) });
  const link = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 100, 20] });
  landscape.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(link)]));
  return doc;
}

async function normalized() {
  const source = await chromeLikePdf();
  return PDFDocument.load(await normalizeToA4(await source.save()));
}

const rectOf = (annots: PDFArray) =>
  (annots.lookup(0, PDFDict).lookup(PDFName.of("Rect"), PDFArray).asArray() as PDFNumber[]).map(
    (n) => n.asNumber(),
  );

describe("normalizeToA4", () => {
  it("横向きの名前付きリンクとしおりを本文と同じ座標へ変換する", async () => {
    const source = await chromeLikePdf();
    const landscape = source.getPage(1);
    const destination = source.context.obj([landscape.ref, "XYZ", 60, 566, null]);
    source.catalog.set(PDFName.of("Dests"), source.context.obj({ appendix: destination }));
    const named = source.context.obj([landscape.ref, "XYZ", 100, 500, null]);
    source.catalog.set(
      PDFName.of("Names"),
      source.context.obj({ Dests: { Names: [PDFString.of("test-results"), named] } }),
    );
    const item = source.context.register(
      source.context.obj({
        Title: PDFString.of("付録"),
        Dest: source.context.obj([landscape.ref, "XYZ", 80, 540, null]),
      }),
    );
    source.catalog.set(
      PDFName.of("Outlines"),
      source.context.obj({ First: item, Last: item, Count: 1 }),
    );
    const result = await PDFDocument.load(await normalizeToA4(await source.save()));
    const direct = result.catalog
      .lookup(PDFName.of("Dests"), PDFDict)
      .lookup(PDFName.of("appendix"), PDFArray);
    expect(
      direct
        .asArray()
        .slice(2, 4)
        .map((n) => (n as PDFNumber).asNumber()),
    ).toEqual([CHROME_LANDSCAPE[1] - 566, 60]);
    const tree = result.catalog
      .lookup(PDFName.of("Names"), PDFDict)
      .lookup(PDFName.of("Dests"), PDFDict)
      .lookup(PDFName.of("Names"), PDFArray)
      .lookup(1, PDFArray);
    expect(
      tree
        .asArray()
        .slice(2, 4)
        .map((n) => (n as PDFNumber).asNumber()),
    ).toEqual([CHROME_LANDSCAPE[1] - 500, 100]);
    const outline = result.catalog
      .lookup(PDFName.of("Outlines"), PDFDict)
      .lookup(PDFName.of("First"), PDFDict)
      .lookup(PDFName.of("Dest"), PDFArray);
    expect(
      outline
        .asArray()
        .slice(2, 4)
        .map((n) => (n as PDFNumber).asNumber()),
    ).toEqual([CHROME_LANDSCAPE[1] - 540, 80]);
  });
  it("すべてのページを正確な A4 縦の紙面にし、横のページは 90 度回して表示する", async () => {
    const doc = await normalized();

    for (const page of doc.getPages()) {
      expect(page.getMediaBox()).toEqual({
        x: 0,
        y: 0,
        width: A4_PORTRAIT[0],
        height: A4_PORTRAIT[1],
      });
      expect(page.node.get(PDFName.of("CropBox"))).toBeUndefined();
    }
    expect(doc.getPages().map((page) => page.getRotation().angle)).toEqual([0, 90]);
  });

  it("横のページの中身は、表示したときに元の向きになるよう回して紙面に収める", async () => {
    const page = (await normalized()).getPage(1);
    const first = page.node.lookup(PDFName.of("Contents"), PDFArray).lookup(0, PDFRawStream);
    const operators = new TextDecoder().decode(decodePDFRawStream(first).decode());
    // 元の左下 (0, 0) は、回した紙面の右下 (横の高さ, 0) に来る（/Rotate 90 で表示すると左下に戻る）
    expect(operators).toContain(`0 1 -1 0 ${CHROME_LANDSCAPE[1]} 0 cm`);
    // リンクの位置も同じように回す
    expect(rectOf(page.node.lookup(PDFName.of("Annots"), PDFArray))).toEqual([
      CHROME_LANDSCAPE[1] - 20,
      0,
      CHROME_LANDSCAPE[1],
      100,
    ]);
  });

  it("文書の作成者や更新日時を書き換えない", async () => {
    const source = await chromeLikePdf();
    source.setProducer("Skia/PDF");
    const doc = await PDFDocument.load(await normalizeToA4(await source.save()), {
      updateMetadata: false,
    });
    expect(doc.getProducer()).toBe("Skia/PDF");
  });
});
