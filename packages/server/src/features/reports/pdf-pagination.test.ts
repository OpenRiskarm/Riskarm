import { type PDFArray, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { readReportPageMap } from "./pdf-pagination";

async function fixture(nameTree = false) {
  const doc = await PDFDocument.create();
  const first = doc.addPage();
  const second = doc.addPage();
  const entries = {
    "finding-1": doc.context.obj([first.ref, "XYZ", 0, 700, null]),
    "remediation-1": doc.context.obj([second.ref, "XYZ", 0, 500, null]),
  };
  if (nameTree) {
    const names = doc.context.obj([]) as PDFArray;
    for (const [key, value] of Object.entries(entries)) {
      names.push(PDFString.of(key));
      names.push(doc.context.obj({ D: value }));
    }
    doc.catalog.set(
      PDFName.of("Names"),
      doc.context.obj({ Dests: { Kids: [doc.context.obj({ Names: names })] } }),
    );
  } else doc.catalog.set(PDFName.of("Dests"), doc.context.obj(entries));
  return doc.save();
}

describe("PDFのリンク先のページ番号", () => {
  it.each([false, true])("直接辞書と名前ツリーから物理ページを解決する (%s)", async (tree) => {
    expect(await readReportPageMap(await fixture(tree), ["finding-1", "remediation-1"])).toEqual({
      "finding-1": 1,
      "remediation-1": 2,
    });
  });
  it("参照先がなければ誤ったページ番号を出力せず失敗する", async () => {
    await expect(readReportPageMap(await fixture(), ["finding-99"])).rejects.toThrow("finding-99");
  });
  it("ページ参照がないレポートは空の対応表を返す", async () => {
    expect(await readReportPageMap(await fixture(), [])).toEqual({});
  });
});
