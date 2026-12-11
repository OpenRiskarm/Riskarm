import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { Tree } from "@lezer/common";
import { describe, expect, it } from "vitest";
import { captionAltText } from "./image-file";
import { hasLeftoverInMarkdown } from "./leftover-in-markdown";
import { LEFTOVER_MESSAGE } from "./leftover-markers";
import { findMarkdownIssues } from "./lint";
import { SNIPPETS } from "./snippets";

const EMPTY_TREE = Tree.empty;

const messages = (text: string) =>
  findMarkdownIssues(text).map((issue) => [text.slice(issue.from, issue.to), issue.message]);

describe("findMarkdownIssues", () => {
  it("テンプレートの穴埋めの記号を検出する", () => {
    const issues = messages("概要 !!TODO!! と {Cookie名} と {{ 数 }} を埋める");
    expect(issues.map(([text]) => text)).toEqual(["!!TODO!!", "{Cookie名}", "{{ 数 }}"]);
    expect(issues[0][1]).toMatch(/テンプレート/);
  });

  it("コード内の {{…}} は穴埋めの記号とみなさない", () => {
    expect(messages("```\n{{数}}\n```\nと `{{数}}`")).toEqual([]);
  });

  it("日本語を含まない {{…}} と {…} は SSTI のペイロードなのでコードの外でも穴埋めの記号とみなさない", () => {
    // "${" をそのまま書くと biome の noTemplateCurlyInString に当たるので分けて書く
    const payloads = [
      "{{7*7}}",
      "{{config.items()}}",
      "$" + "{{7*7}}",
      "{7*7}",
      "$" + "{7*7}",
      "<%= 7*7 %>",
      "#{7*7}",
    ];
    expect(messages(payloads.join(" と "))).toEqual([]);
  });

  it("日本語を含む {{…}} は穴埋めの記号とみなす", () => {
    expect(messages("{{参照されたデータ}} と {{CVE 番号}}").map(([t]) => t)).toEqual([
      "{{参照されたデータ}}",
      "{{CVE 番号}}",
    ]);
  });

  it("コード内でも !!TODO!! は検出する", () => {
    expect(messages("```\n!!TODO!!\n```").map(([t]) => t)).toEqual(["!!TODO!!"]);
  });

  it("マスクされていない認証情報を警告する", () => {
    const text = [
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc",
      "Cookie: session=abcdef123456",
      "user=a&password=hunter2",
    ].join("\n");
    const found = messages(text);
    expect(found).toHaveLength(3);
    for (const [, message] of found) expect(message).toMatch(/マスク/);
  });

  it("伏せ字にした認証情報は警告しない", () => {
    expect(messages("Authorization: Bearer ****\nCookie: session=xxxx\npassword=***")).toEqual([]);
  });

  it("アップロードが終わっていない画像を警告する", () => {
    expect(messages("![アップロード中(3): shot]()")[0][1]).toMatch(/アップロード/);
  });

  it("Cookie は2つ目以降の値も確認し、Set-Cookie は属性を値とみなさない", () => {
    expect(messages("Cookie: _ga=xxxx; session=realsecret").map(([t]) => t)).toEqual([
      "realsecret",
    ]);
    expect(messages("Cookie: a=; b=secret").map(([t]) => t)).toEqual(["secret"]);
    expect(
      messages("Set-Cookie: sid=abc123; Path=/; HttpOnly; SameSite=Lax").map(([t]) => t),
    ).toEqual(["abc123"]);
  });

  it("本文中の `password=` のような記述は警告しない", () => {
    expect(messages("パラメータ `password=` に SQLi")).toEqual([]);
  });

  it("JSON の password や接頭辞付きの名前も検出する", () => {
    expect(messages('{"password":"hunter2"}').map(([t]) => t)).toEqual(["hunter2"]);
    expect(messages("new_password=hunter2&x=1").map(([t]) => t)).toEqual(["hunter2"]);
    expect(messages("password=ab]cd").map(([t]) => t)).toEqual(["ab]cd"]);
  });

  it("よく使われる伏せ字は警告しない", () => {
    const masked = [
      "Cookie: session=●●●●",
      "Authorization: Bearer ＊＊＊＊",
      "password=REDACTED",
      "password=（省略）",
      "Authorization: Bearer",
    ].join("\n");
    expect(messages(masked)).toEqual([]);
  });

  it("画像のキャプションに書いた伏せ字は、エスケープや後ろの記法を含めずに判定する", () => {
    const captions = [
      "password=****",
      "password=[REDACTED]",
      "password=<token> の例",
      "pwd=(省略)",
    ];
    for (const caption of captions) {
      expect(messages(`![${captionAltText(caption)}](/api/attachments/x.png)`)).toEqual([]);
    }
    expect(messages(`![${captionAltText("password=hunter2")}](/a.png)`).map(([t]) => t)).toEqual([
      "hunter2",
    ]);
  });

  it("環境変数の PWD や変数展開の書き方は認証情報とみなさない", () => {
    expect(messages("```console\n$ env\nPWD=/home/user\n```")).toEqual([]);
    const variable = ["$", "{PASSWORD}"].join("");
    expect(messages(`password=${variable}`)).toEqual([]);
  });

  it("API キーのヘッダも検出する", () => {
    expect(messages("X-API-Key: sk_live_abcdef").map(([t]) => t)).toEqual(["sk_live_abcdef"]);
  });

  it("リスト内の字下げされたコードブロックの {{…}} も穴埋めの記号とみなさない", () => {
    expect(messages("1. 手順\n   ```http\n   GET /?q={{数}}\n   ```")).toEqual([]);
  });

  it("閉じフェンスが開きより長くてもコードの終わりとみなす", () => {
    expect(messages("```\n{{数}}\n````\n{{ 数 }}").map(([t]) => t)).toEqual(["{{ 数 }}"]);
  });

  it("{…名} はコード内でも穴埋めの記号とみなす", () => {
    expect(messages("```http\nHost: {ホスト名}\n```").map(([t]) => t)).toEqual(["{ホスト名}"]);
  });

  it("大きな HTTP ダンプの貼り付けでも実用的な時間で終わる", () => {
    const request = [
      "POST /api/login HTTP/1.1",
      "Host: example.com",
      "Cookie: _ga=xxxx; session=●●●●",
      "Content-Type: application/json",
      "",
      '{"user":"a","password":"****"}',
    ].join("\n");
    const dump = `\`\`\`http\n${Array(2000).fill(request).join("\n\n")}\n\`\`\``;
    const start = performance.now();
    expect(findMarkdownIssues(dump)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("Cookie ヘッダの後の長い空白で固まらない（正規表現の後戻り）", () => {
    const start = performance.now();
    findMarkdownIssues(`Cookie:${" ".repeat(20000)}x`, EMPTY_TREE);
    expect(performance.now() - start).toBeLessThan(200);
  });

  it("スニペット自体は警告を出さない", () => {
    for (const snippet of SNIPPETS) expect(messages(snippet.text)).toEqual([]);
  });
});

describe("hasLeftoverInMarkdown", () => {
  it("エディタの警告と同じ判定になる", () => {
    const cases: [string, boolean][] = [
      ["概要 !!TODO!! を埋める", true],
      ["```\n!!TODO!!\n```", true],
      ["`{Cookie名}` を確認する", true],
      ["{{参照されたデータ}} を表示する", true],
      ["| 列 |\n| --- |\n| {{値の例}} |", true],
      ["- 項目\n  - <b>{{対象}}</b>", true],
      ["```\n{{数}}\n```\nと `{{数}}`", false],
      ["1. 手順\n   ```http\n   GET /?q={{数}}\n   ```", false],
      ["    {{字下げのコード}}", false],
      ["[リンク](https://example.com/{{対象のパス}})", true],
      ["![図](https://example.com/{{画像のパス}}.png)", true],
      ['[リンク](https://example.com "{{説明}}")', true],
      ["{{**対象**の値}}", true],
      ["{{対象\\_値}}", true],
      ["{{確認したURL https://example.com/a}}", true],
      ["{{対象 <b>x</b>}}", true],
      ["{{a `日本` b}}", true],
      ["> ```\n> {{数}}\n> ```", false],
      ["`{{数}}` と `{{数}}` と {{対象}}", true],
      ["| `{{数}}` |\n| --- |\n| `{{数}}` |", false],
      ["{{7*7}} と $" + "{{7*7}}", false],
      ["埋めた本文", false],
      ["手順の例です。\n\n    GET /?q={{数}}", false],
      ["a\r\n\r\n    {{数}}", false],
      ["a\n\n   ```\n   {{数}}\n   ```", false],
      ["- a\n\n      {{数}}", false],
      ["1. a\n\n       {{数}}", false],
      ["> a\n>\n>     {{数}}", false],
      ["説明\n\n  `{{数}}` を送る。  \n次の行", false],
      ["1. 送信する\n\t```\n\t{{数}}\n\t```", false],
      ["- a\n\n\t```\n\t{{数}}\n\t```", false],
      ["`| a |\n|---|\n| `{{数}}`", true],
    ];
    // エディタと同じ設定の言語の構文木で判定し、拡張の違いで食い違わないことも確かめる
    const editorParser = markdown({ base: markdownLanguage, codeLanguages: languages }).language
      .parser;
    for (const [text, expected] of cases) {
      const fromEditor = findMarkdownIssues(text, editorParser.parse(text)).some(
        (i) => i.message === LEFTOVER_MESSAGE,
      );
      expect([text, hasLeftoverInMarkdown(text)]).toEqual([text, expected]);
      expect([text, fromEditor]).toEqual([text, expected]);
    }
  });
});
