/**
 * テンプレートの穴埋めの記号（Finding の作成時に書き換える箇所）。警告の判定と、テンプレートの編集画面の説明で使う。
 * 構文解析器に依存しない軽いファイルに置き、エントリーに含まれる画面からも読めるようにする。
 * Markdown の構文木を使う判定は leftover-in-markdown.ts に置く
 */

/** コードの中でも外でも穴埋めの記号とみなす正規表現 */
export const LEFTOVERS_ANYWHERE = [/!!TODO!!/g, /\{[^{}\n]{1,30}名\}/g];
/**
 * コードの外だけで穴埋めの記号とみなす正規表現。テンプレートの {{…}} は日本語で書くので、日本語を含むものに限る。
 * `{{7*7}}` や `${{7*7}}` のような SSTI のペイロードはコードの外やタイトルに書いても警告しない
 */
export const LEFTOVERS_OUTSIDE_CODE = [
  /\{\{[^{}\n]*[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}][^{}\n]*\}\}/gu,
];

export const LEFTOVER_MESSAGE =
  "テンプレートの穴埋めの記号が残っています。記号を実際の内容に書き換えてください";

/** Markdown ではない1行の文字列（タイトルなど）用。コードの範囲が無いので、全体を両方の正規表現で調べる */
export function hasLeftoverMarker(text: string): boolean {
  // search は g フラグの lastIndex に左右されない
  return [...LEFTOVERS_ANYWHERE, ...LEFTOVERS_OUTSIDE_CODE].some((p) => text.search(p) >= 0);
}

/** 上の正規表現と揃える */
export const LEFTOVER_MARKERS_HELP = {
  title: "Finding の作成時に書き換える箇所を示す記号。残っていると入力欄に警告を表示する",
  markers: [
    "!!TODO!!",
    "{パラメータ名} のように「名」で終わる {…}",
    "コードの外にある、日本語を含む {{…}}",
  ],
} as const;
