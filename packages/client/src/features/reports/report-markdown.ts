/**
 * サニタイズ済みの本文HTMLから印刷処理用の予約属性だけを除去する。
 * 表の列構造やコードの文字列はそのまま保持する。
 * @example stripReportControlAttributes(renderMarkdown(source))
 */
export function stripReportControlAttributes(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const node of doc.body.querySelectorAll("*")) {
    for (const attribute of Array.from(node.attributes)) {
      if (attribute.name.startsWith("data-report-")) node.removeAttribute(attribute.name);
    }
  }
  return doc.body.innerHTML;
}
