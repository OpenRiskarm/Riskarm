export interface Snippet {
  label: string;
  text: string;
}

/** 指摘事項でよく使う定型ブロック。認証情報の例は lint に掛からないよう伏せ字にしておく */
export const SNIPPETS: Snippet[] = [
  {
    label: "HTTP リクエスト",
    text: [
      "```http",
      "POST /path HTTP/1.1",
      "Host: example.com",
      "Content-Type: application/x-www-form-urlencoded",
      "",
      "param=value",
      "```",
    ].join("\n"),
  },
  {
    label: "HTTP レスポンス",
    text: [
      "```http",
      "HTTP/1.1 200 OK",
      "Content-Type: text/html; charset=UTF-8",
      "",
      "<html>…</html>",
      "```",
    ].join("\n"),
  },
  {
    label: "PoC (JavaScript)",
    text: [
      "```javascript",
      'fetch("https://example.com/api", { credentials: "include" })',
      "  .then((res) => res.text())",
      "  .then(console.log);",
      "```",
    ].join("\n"),
  },
  {
    label: "PoC (HTML)",
    text: [
      "```html",
      '<form action="https://example.com/path" method="POST">',
      '  <input type="hidden" name="param" value="value">',
      "</form>",
      "<script>document.forms[0].submit();</script>",
      "```",
    ].join("\n"),
  },
  {
    label: "コマンドと実行結果",
    text: ["```console", "$ command", "output", "```"].join("\n"),
  },
  {
    label: "表",
    text: "| 項目 | 内容 |\n| --- | --- |\n|  |  |",
  },
  {
    label: "注記",
    text: "> **注記:** ",
  },
];
