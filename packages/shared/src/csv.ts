/** 表計算ソフトが数式として実行する先頭の文字（CSV インジェクション） */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

const escapeCell = (value: string) => {
  const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** RFC 4180 の CSV（行末は CRLF）。BOM は付けない（ダウンロードの応答で付ける） */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => `${row.map(escapeCell).join(",")}\r\n`).join("");
}
