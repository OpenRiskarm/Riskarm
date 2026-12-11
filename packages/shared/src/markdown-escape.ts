/**
 * Markdown や HTML の記号として読まれる文字を \ でエスケープする（CommonMark はどの ASCII の記号もエスケープできる）。
 * 平文を Markdown の中にそのまま置くときに使う。行頭の一覧や番号の記号は対象外
 */
export function escapeMarkdownPunctuation(text: string): string {
  return text.replace(/[\\`*_[\]<>|~&#]/g, "\\$&");
}
