import {
  concatTransformationMatrix,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  type PDFPage,
  PDFRef,
  popGraphicsState,
  pushGraphicsState,
} from "pdf-lib";

/** 正確な A4 縦（pt）。Chrome の A4 は 594.96 x 841.92 でわずかにずれる */
export const A4_PORTRAIT: [number, number] = [595.28, 841.89];

/**
 * 後処理のバージョン。R2 に保存した PDF のハッシュに含め、後処理を変えたら作り直させる
 * （報告書と画面が同じでも、以前の後処理の PDF を返さない）
 */
export const PAGE_SIZE_VERSION = 3;

/**
 * Chrome の PDF のすべてのページを A4 縦の紙面にする。
 * 付録の A4 横のページは、Chrome が幅と高さを入れ替えた紙面（842 x 595）で出力する。
 * プリンターや印刷サービスによっては A4 と見なさず印刷できないので、
 * A4 縦の紙面に中身を回して描き、/Rotate 90 で横向きに表示させる（Word や Acrobat の横向きと同じ形）。
 * 読み込み済みの PDFDocument を渡すと、それを書き換える。
 */
export async function normalizeToA4(
  pdf: Uint8Array | PDFDocument,
  options: { footers?: boolean } = {},
): Promise<Uint8Array> {
  // 作成者・更新日時は Chrome の出力のまま残す
  const doc =
    pdf instanceof PDFDocument ? pdf : await PDFDocument.load(pdf, { updateMetadata: false });
  if (options.footers) {
    const { addReportFooters } = await import("./pdf-footer");
    await addReportFooters(doc);
  }
  const landscapeBoxes = new Map(
    doc
      .getPages()
      .filter((page) => page.getWidth() > page.getHeight())
      .map((page) => [page.ref.toString(), page.getMediaBox()]),
  );
  rotateDestinations(doc, landscapeBoxes);
  for (const page of doc.getPages()) {
    const { width, height } = page.getMediaBox();
    if (width > height) rotateLandscape(doc, page);
    page.setSize(...A4_PORTRAIT);
  }
  // オブジェクトストリームにまとめない。Chrome の出力と同じ構造のままにし、圧縮の CPU も使わない
  return doc.save({ useObjectStreams: false });
}

/** 横の紙面の中身と注釈を、左に 90 度回して縦の紙面に置く（表示は /Rotate 90 で右に回して戻す） */
function rotateLandscape(doc: PDFDocument, page: PDFPage): void {
  const { x, y, height } = page.getMediaBox();
  // (px, py) → (height - (py - y), px - x)
  const start = doc.context.register(
    doc.context.contentStream([
      pushGraphicsState(),
      concatTransformationMatrix(0, 1, -1, 0, height, 0),
      concatTransformationMatrix(1, 0, 0, 1, -x, -y),
    ]),
  );
  const end = doc.context.register(doc.context.contentStream([popGraphicsState()]));
  // 読み込んだページの Contents は単一のストリームのことがあり、配列にしないと前後に挟めない
  page.node.normalize();
  page.node.wrapContentStreams(start, end);

  // shortcut: 注釈は Rect だけを回す。QuadPoints などを持つ注釈を付録に置くなら同じように回す
  const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  for (let i = 0; i < (annots?.size() ?? 0); i++) {
    const annot = annots?.lookupMaybe(i, PDFDict);
    const rect = annot?.lookupMaybe(PDFName.of("Rect"), PDFArray);
    if (!annot || !rect) continue;
    const [x1, y1, x2, y2] = rect.asArray().map((n) => (n as PDFNumber).asNumber());
    annot.set(
      PDFName.of("Rect"),
      doc.context.obj([height - (y2 - y), x1 - x, height - (y1 - y), x2 - x]),
    );
  }
  page.setRotation(degrees(90));
}

/** 名前付きリンク、しおり、GoToアクションに共有された参照先も1回だけ変換する。 */
function rotateDestinations(
  doc: PDFDocument,
  boxes: Map<string, { x: number; y: number; height: number }>,
) {
  const visited = new Set<PDFObject>();
  const coordinate = (value: PDFObject | undefined, transform: (n: number) => number) =>
    value instanceof PDFNumber ? PDFNumber.of(transform(value.asNumber())) : PDFNull;
  function visit(value: PDFObject) {
    if (visited.has(value)) return;
    visited.add(value);
    if (value instanceof PDFDict) {
      for (const key of value.keys()) {
        const child = value.get(key);
        if (child) visit(child);
      }
    } else if (value instanceof PDFArray) {
      const page = value.get(0);
      const fit = value.get(1);
      const box = page instanceof PDFRef ? boxes.get(page.toString()) : undefined;
      if (box && fit instanceof PDFName) {
        const mode = fit.decodeText();
        const left = value.get(2);
        const top = value.get(3);
        if (mode === "XYZ") {
          value.set(
            2,
            coordinate(top, (n) => box.height - (n - box.y)),
          );
          value.set(
            3,
            coordinate(left, (n) => n - box.x),
          );
        } else if (mode === "FitH" || mode === "FitBH") {
          value.set(1, PDFName.of(mode === "FitH" ? "FitV" : "FitBV"));
          value.set(
            2,
            coordinate(left, (n) => box.height - (n - box.y)),
          );
        } else if (mode === "FitV" || mode === "FitBV") {
          value.set(1, PDFName.of(mode === "FitV" ? "FitH" : "FitBH"));
          value.set(
            2,
            coordinate(left, (n) => n - box.x),
          );
        } else if (mode === "FitR") {
          const bottom = value.get(3),
            right = value.get(4),
            upper = value.get(5);
          value.set(
            2,
            coordinate(upper, (n) => box.height - (n - box.y)),
          );
          value.set(
            3,
            coordinate(left, (n) => n - box.x),
          );
          value.set(
            4,
            coordinate(bottom, (n) => box.height - (n - box.y)),
          );
          value.set(
            5,
            coordinate(right, (n) => n - box.x),
          );
        }
      }
      for (const child of value.asArray()) visit(child);
    }
  }
  for (const [, value] of doc.context.enumerateIndirectObjects()) visit(value);
}
