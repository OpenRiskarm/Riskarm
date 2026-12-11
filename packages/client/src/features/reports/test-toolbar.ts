/** ツールバーの戻るボタンと右の操作の文字を左からの順に返す。読み込み中のスケルトンと読み込み後の形を比べるときに使う */
export function reportToolbarLabels(): (string | null | undefined)[] {
  const row = document.querySelector("header > div");
  if (!row) throw new Error("報告書のツールバーがありません");
  const [start, end] = row.children;
  return [
    start?.firstElementChild?.textContent,
    ...[...(end?.children ?? [])].map((item) => item.textContent),
  ];
}
