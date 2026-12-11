import { describe, expect, it } from "vitest";
import { disableAutolinks, findFindingRefs } from "./markdown-syntax";

const found = (text: string) =>
  findFindingRefs(text).map(({ from, to, id, label }) => [text.slice(from, to), id, label]);

describe("findFindingRefs", () => {
  it("エスケープした括弧を含むラベルの参照を範囲ごと見つけ、コード・画像・他のリンクは除く", () => {
    const text = [
      "前 [a\\]b](finding:3) 後",
      "`[x](finding:4)`",
      "```\n[y](finding:5)\n```",
      "![z](finding:6) [w](https://example.com/finding:7) \\[v](finding:8)",
    ].join("\n\n");
    expect(found(text)).toEqual([["[a\\]b](finding:3)", 3, "a\\]b"]]);
  });

  it("描画でリンクになる他の書き方も参照とみなす", () => {
    expect(found('[a](<finding:1>) [b](finding:2 "題") <finding:3>')).toEqual([
      ["[a](<finding:1>)", 1, "a"],
      ['[b](finding:2 "題")', 2, "b"],
      ["<finding:3>", 3, "finding:3"],
    ]);
  });

  it("参照形式のリンクは、ラベルで定義を引く", () => {
    expect(found("[c][Def] と [def] と [e]\n\n[DEF]: finding:4\n[e]: <finding:5>")).toEqual([
      ["[c][Def]", 4, "c"],
      ["[def]", 4, "def"],
      ["[e]", 5, "e"],
    ]);
  });

  it("ラベルに URL やメールアドレスがあっても、リンク先で判定する", () => {
    expect(
      found(
        "[https://example.com/login の XSS](finding:5) [admin@example.com 宛][r]\n\n[r]: finding:6",
      ),
    ).toEqual([
      ["[https://example.com/login の XSS](finding:5)", 5, "https://example.com/login の XSS"],
      ["[admin@example.com 宛][r]", 6, "admin@example.com 宛"],
    ]);
  });

  it("定義の無い [ ] は文字として扱い、隣や外側の参照を見つける", () => {
    expect(
      found("[参考][XSS](finding:3) と [[重要] XSS](finding:1)\n\u{1F600}[a][b](finding:2)"),
    ).toEqual([
      ["[XSS](finding:3)", 3, "XSS"],
      ["[[重要] XSS](finding:1)", 1, "[重要] XSS"],
      ["[b](finding:2)", 2, "b"],
    ]);
  });

  it("CRLF の改行でも、HTML のブロックの後ろの参照を見つける", () => {
    expect(
      found("<details>\r\n<summary>詳細</summary>\r\n\r\n[x](finding:1)\r\n\r\n</details>"),
    ).toEqual([["[x](finding:1)", 1, "x"]]);
  });

  it("/ で閉じたタグだけの行は、描画と同じく HTML のブロックとして扱う", () => {
    expect(found('<img src="a.png" />\n[x](finding:2)\n\n[y](finding:3)')).toEqual([
      ["[y](finding:3)", 3, "y"],
    ]);
  });

  it("リンク・コード・自動リンクの中の URL や、ホスト名の無い http:// の後ろの参照は含める", () => {
    const ids = (markdown: string) => findFindingRefs(markdown).map((ref) => ref.id);
    expect(ids("[CWE-79](https://cwe.mitre.org/79.html)に該当し、[XSS](finding:3)と同じ")).toEqual([
      3,
    ]);
    expect(ids("`https://example.com/api`に対しても[IDOR](finding:5)と同様")).toEqual([5]);
    expect(ids("<https://example.com/admin>では[IDOR](finding:5)も確認")).toEqual([5]);
    expect(ids("[https://example.comにおけるXSS](finding:2)と[CSRF](finding:3)")).toEqual([2, 3]);
    expect(ids("http://やjavascript:を指定でき、[リダイレクト](finding:3)と同様")).toEqual([3]);
  });

  it("空白を挟まずに URL の直後に書いた参照は、描画と同じく URL の一部として含めない", () => {
    expect(
      found("https://example.com[x](finding:2) と www.example.com[y](finding:3) と [z](finding:4)"),
    ).toEqual([["[z](finding:4)", 4, "z"]]);
  });

  it("URL が書式・タグ・メールアドレスで終わるかは描画と同じく判定し、URL の後ろで始まる書式やコードは URL に含める", () => {
    const ids = (markdown: string) => findFindingRefs(markdown).map((ref) => ref.id);
    expect(ids("連絡先 admin@example.com[x](finding:1)")).toEqual([1]);
    expect(ids("**https://x.com**[x](finding:1) ~~https://x.com~~[y](finding:2)")).toEqual([1, 2]);
    expect(ids("<b>https://x.com</b>[x](finding:1) https://x.com<br>[y](finding:2)")).toEqual([
      1, 2,
    ]);
    expect(ids("参照URL: https://example.com/login<finding:1>")).toEqual([1]);
    expect(ids("WWW.x.com[x](finding:1) HTTPS://x.com[y](finding:2)")).toEqual([1]);
    expect(ids("https://x.com**b**[x](finding:1)")).toEqual([]);
    expect(ids("**https://x.com[x](finding:1)**")).toEqual([]);
    expect(ids("https://x.com`c`[x](finding:1)")).toEqual([]);
    expect(ids("https://x.com/*a*[x](finding:1)")).toEqual([]);
    // 書式やコードの中でも、URL は空白で終わる
    expect(
      ids("対象はhttps://example.comの**HttpOnly 属性**[Cookie の不備](finding:1)を参照"),
    ).toEqual([1]);
    expect(ids("https://x.com`a b`[x](finding:1) https://x.com/*a b*[y](finding:2)")).toEqual([
      1, 2,
    ]);
    // パスのある URL も、書式の終わりで終わる
    expect(
      ids("**https://example.com/admin**[x](finding:1) ~~https://example.com/a~~[y](finding:2)"),
    ).toEqual([1, 2]);
    // 表は列に分けてから読むので、URL は列の区切りで終わる
    expect(
      ids(
        "|URL|関連|\n|---|---|\n|https://example.com/login|[XSS](finding:1)|\nwww.x.com|[y](finding:2)",
      ),
    ).toEqual([1, 2]);
    // URL がコードの中の空白で終わると、描画ではコードの閉じの ` が次の ` と組になり、その間の参照はコードになる
    expect(
      ids(
        "https://example.com/loginに`admin' OR 1=1--`を入力すると[SQLi](finding:2)と同様に`users`テーブル\n`POST /login`を送ると<finding:3>と同様に`id`",
      ),
    ).toEqual([]);
  });

  it("定義の無い参照形式の画像は文字として扱い、後ろや中の参照を見つける", () => {
    const ids = (markdown: string) => findFindingRefs(markdown).map((ref) => ref.id);
    expect(ids("必ず確認すること![参考][XSS](finding:3)")).toEqual([3]);
    expect(ids("対応が必要です![詳細は[XSS](finding:1)を参照]")).toEqual([1]);
  });

  it("コードブロックに入れずに貼った長い応答でも、参照の判定は文書の長さに比例する時間で終わる", () => {
    const body = Array.from({ length: 20000 }, (_, i) => `  "key${i}": "value ${i}",`).join("\n");
    expect(findFindingRefs(`${body}\n[XSS](finding:1)`).map((ref) => ref.id)).toEqual([1]);
  });

  it("同じ参照が URL の続きと文の中にあれば、描画でリンクになる方を返す", () => {
    const text =
      "URLはhttps://example.com/loginで[XSS](finding:3)と同じ。\n[XSS](finding:3)を参照 ![図 [XSS](finding:3)](a.png)";
    expect(findFindingRefs(text).map((ref) => ref.from)).toEqual([text.indexOf("\n") + 1]);
  });

  it("複数行や引用・一覧・表の中のラベルの参照も、描画のリンクと対応づける", () => {
    expect(
      found(
        "> [a\n> b](finding:1)\n\n- [c\n  d](finding:2)\n\n| x |\n|---|\n| [e\\|f](finding:3) |",
      ),
    ).toEqual([
      ["[a\n> b](finding:1)", 1, "a\n> b"],
      ["[c\n  d](finding:2)", 2, "c\n  d"],
      ["[e\\|f](finding:3)", 3, "e\\|f"],
    ]);
  });

  it("リンク先の \\ のエスケープは描画と同じく外して判定し、自動リンクの中では外さない", () => {
    expect(found("[x](finding\\:1) [y][a] <finding\\:3>\n\n[a]: finding\\:2")).toEqual([
      ["[x](finding\\:1)", 1, "x"],
      ["[y][a]", 2, "y"],
    ]);
  });

  it("画像の代替テキストの中は除き、取り消し線の中は描画と同じく参照とみなす", () => {
    expect(found("![a [y](finding:8)](i.png) ~[x](finding:1)~")).toEqual([
      ["[x](finding:1)", 1, "x"],
    ]);
  });
});

describe("disableAutolinks", () => {
  it("ドメインに . の無い URL・ftp・mailto も自動リンクにならない形にし、エスケープ済みの記号はそのまま残す", () => {
    expect(
      disableAutolinks(
        "http://localhost:8080/admin と ftp://example.com と mailto:info@example.com と a\\@b",
      ),
    ).toBe(
      "http\\://localhost:8080/admin と ftp\\://example.com と mailto\\:info\\@example.com と a\\@b",
    );
  });

  it("文字の中の URL・www・メールアドレスを自動リンクにならない形にし、リンクの URL とコードは残す", () => {
    expect(
      disableAutolinks(
        "https://example.com/a?q=1\\&p=2 と www.example.com と admin@example.com と [a](https://x.test) と `https://code`",
      ),
    ).toBe(
      "https\\://example.com/a?q=1\\&p=2 と www\\.example.com と admin\\@example.com と [a](https://x.test) と `https://code`",
    );
  });
});
