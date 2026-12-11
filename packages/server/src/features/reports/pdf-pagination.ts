import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
} from "pdf-lib";

/**
 * PDFの内部リンクから、参照される見出しの物理ページ番号（1始まり）を取得する。
 * 見つからない参照先は生成失敗として扱う。
 * @example await readReportPageMap(pdf, ["finding-1", "remediation-1"])
 */
export async function readReportPageMap(
  pdf: Uint8Array | PDFDocument,
  targets: readonly string[],
): Promise<Record<string, number>> {
  if (targets.length === 0) return {};
  const doc =
    pdf instanceof PDFDocument ? pdf : await PDFDocument.load(pdf, { updateMetadata: false });
  const pages = doc.getPages();
  const destinations = new Map<string, unknown>();
  const direct = doc.catalog.lookupMaybe(PDFName.of("Dests"), PDFDict);
  for (const key of direct?.keys() ?? []) destinations.set(key.decodeText(), direct?.lookup(key));
  function visit(tree: PDFDict) {
    const names = tree.lookupMaybe(PDFName.of("Names"), PDFArray);
    for (let i = 0; names && i < names.size(); i += 2) {
      const name = names.lookup(i);
      if (name instanceof PDFString || name instanceof PDFHexString)
        destinations.set(name.decodeText(), names.lookup(i + 1));
    }
    const kids = tree.lookupMaybe(PDFName.of("Kids"), PDFArray);
    for (let i = 0; kids && i < kids.size(); i++) visit(kids.lookup(i, PDFDict));
  }
  const names = doc.catalog
    .lookupMaybe(PDFName.of("Names"), PDFDict)
    ?.lookupMaybe(PDFName.of("Dests"), PDFDict);
  if (names) visit(names);
  const result: Record<string, number> = {};
  for (const target of targets) {
    const value = destinations.get(target);
    const destination =
      value instanceof PDFDict ? value.lookupMaybe(PDFName.of("D"), PDFArray) : value;
    const reference = destination instanceof PDFArray ? destination.get(0) : undefined;
    const index =
      reference instanceof PDFRef
        ? pages.findIndex((page) => page.ref.toString() === reference.toString())
        : reference instanceof PDFNumber
          ? reference.asNumber()
          : -1;
    if (index < 0 || index >= pages.length)
      throw new Error(`PDFのリンク先を解決できませんでした: ${target}`);
    result[target] = index + 1;
  }
  return result;
}
