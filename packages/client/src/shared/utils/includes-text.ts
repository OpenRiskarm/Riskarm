/** 画面側で行う一覧の文字列検索。部分一致で、大文字・小文字を区別しない */
export const includesText = (value: string, text: string): boolean =>
  value.toLowerCase().includes(text.toLowerCase());
