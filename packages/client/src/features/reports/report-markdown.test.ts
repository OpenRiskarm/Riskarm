import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../../shared/utils/markdown";
import { stripReportControlAttributes } from "./report-markdown";

describe("報告書の本文", () => {
  it.each([
    '<table aria-label="ログイン検証"><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr><tr><td>1</td><td>2</td><td>3</td><td>4</td></tr></table>',
    '<table><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr><tr lang="en"><td>One</td><td>Two</td><td>Three</td><td>Four</td></tr></table>',
    '<table><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr><tr><td dir="rtl">مرحبا</td><td>2</td><td>3</td><td>4</td></tr></table>',
  ])("表の名前・言語・文字方向を保持する", (source) => {
    const before = renderMarkdown(source);
    expect(stripReportControlAttributes(before)).toBe(before);
  });
  it("3列の長い証跡コードも比較表の列と行を保持する", () => {
    const html = stripReportControlAttributes(
      renderMarkdown(
        "|比較|保存した値|画面の出力|\n|---|---|---|\n|通常|`012345678901234567890123`|変更なし|\n|検証|`abcdefghijklmnopqrstuvwxyz`|確認済み|",
      ),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll("table")).toHaveLength(1);
    expect(doc.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(doc.querySelectorAll("tbody td")).toHaveLength(6);
    expect(doc.body.textContent).toContain("abcdefghijklmnopqrstuvwxyz");
  });
  it("短いコード付き比較表は列を保つ", () => {
    expect(
      stripReportControlAttributes(
        renderMarkdown("|項目|期待|結果|\n|---|---|---|\n|HTTP|`403`|`200`|"),
      ),
    ).toContain("<table>");
  });
  it.each([
    "<table><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr><tr><td><table><tr><th>a</th><th>b</th><th>c</th><th>d</th></tr><tr><td>1</td><td>2</td><td>3</td><td>4</td></tr></table></td><td>2</td><td>3</td><td>4</td></tr></table>",
    '<table><tr><th>項目</th><th>期待</th><th>結果</th><th>備考</th></tr><tr><th scope="row">認可</th><td>拒否</td><td>許可</td><td>不一致</td></tr></table>',
    '<table><tr><th>権限</th><th>操作</th><th>期待</th><th>結果</th></tr><tr><th scope="rowgroup">管理者</th><td>閲覧</td><td>許可</td><td>許可</td></tr><tr><td></td><td>編集</td><td>許可</td><td>許可</td></tr></table>',
    "<table><tr><th>権限</th><th>操作</th><th>期待</th><th>結果</th></tr><tr><th>管理者</th><td>閲覧</td><td>許可</td><td>許可</td></tr></table>",
  ])("入れ子や行見出しを持つ証跡表の構造を保持する", (source) => {
    const before = new DOMParser().parseFromString(renderMarkdown(source), "text/html");
    const after = new DOMParser().parseFromString(
      stripReportControlAttributes(renderMarkdown(source)),
      "text/html",
    );
    expect(after.querySelectorAll("table")).toHaveLength(before.querySelectorAll("table").length);
    expect(after.body.textContent).toBe(before.body.textContent);
  });

  it.each([
    "<table><tr><th>HTTPメソッド</th><td>POST</td><th>URL</th><td>/login</td></tr></table>",
    "|HTTPメソッド|POST|URL|/login|\n|---|---|---|---|",
  ])("行見出しの表と見出しだけの表を空にしない", (source) => {
    const doc = new DOMParser().parseFromString(
      stripReportControlAttributes(renderMarkdown(source)),
      "text/html",
    );
    expect(doc.body.textContent).toContain("HTTPメソッド");
    expect(doc.body.textContent).toContain("POST");
    expect(doc.body.textContent).toContain("/login");
  });

  it("表・行・セルの参照先IDと内部リンクを保つ", () => {
    const input = renderMarkdown(
      '[証跡](#proof)\n\n<table id="proof"><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr><tr id="record"><td id="value">1</td><td>2</td><td>3</td><td>4</td></tr></table>',
    );
    const doc = new DOMParser().parseFromString(stripReportControlAttributes(input), "text/html");
    for (const id of ["proof", "record", "value"]) expect(doc.getElementById(id)).not.toBeNull();
    expect(doc.querySelector('a[href="#proof"]')).not.toBeNull();
  });
  it("本文の任意HTMLが印刷処理の制御属性を作らない", () => {
    const html = stripReportControlAttributes(
      renderMarkdown(
        '<p data-report-page-target="missing" data-report-ready="true" data-report-error="error" data-report-pagination="{}">診断結果</p>',
      ),
    );
    expect(html).toContain("診断結果");
    expect(html).not.toContain("data-report-");
  });
  it("表題のある証跡表も診断の文脈を欠落させない", () => {
    const html = renderMarkdown(
      "<table><caption>ログイン機能の検証結果</caption><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr><tr><td>1</td><td>2</td><td>3</td><td>4</td></tr></table>",
    );
    expect(stripReportControlAttributes(html)).toContain("ログイン機能の検証結果");
  });
  it("4列以上でも表の列とすべての値、コード、リンクを保持する", () => {
    const html = stripReportControlAttributes(
      renderMarkdown(
        "|操作|URL|値|結果|\n|---|---|---|---|\n|POST|https://example.com/account|`user_id=17`|[確認](https://example.com/proof)|",
      ),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll("table")).toHaveLength(1);
    expect(Array.from(doc.querySelectorAll("th"), (node) => node.textContent)).toEqual([
      "操作",
      "URL",
      "値",
      "結果",
    ]);
    expect(doc.querySelector("code")?.textContent).toBe("user_id=17");
    expect(doc.querySelectorAll("tbody td")).toHaveLength(4);
    expect(doc.querySelector('a[href="https://example.com/proof"]')?.getAttribute("href")).toBe(
      "https://example.com/proof",
    );
  });
  it("サニタイズ済みの安全性を保ち、短い表の比較構造を保つ", () => {
    const html = stripReportControlAttributes(
      renderMarkdown(
        "<script>alert(1)</script>\n\n|項目|期待|結果|\n|---|---|---|\n|認可|拒否|許可|",
      ),
    );
    expect(html).not.toContain("<script");
    expect(html).toContain("<table>");
    expect(html).toContain("許可");
  });
  it("結合セルのある表はセルを欠落させない", () => {
    const input =
      '<table><tr><th colspan="4">比較</th></tr><tr><td>A</td><td>B</td><td>C</td><td>D</td></tr></table>';
    expect(stripReportControlAttributes(input)).toContain('colspan="4"');
  });
  it("インラインコードと未着色のブロックの空白・改行・記号を保持する", () => {
    const source =
      '値は `a  b`。\n\n```nohighlight\n  GET /account?id=1\n\n<p data-report-ready="true">日本語</p>\n```';
    const doc = new DOMParser().parseFromString(
      stripReportControlAttributes(renderMarkdown(source)),
      "text/html",
    );
    expect(doc.querySelector("p code")?.textContent).toBe("a  b");
    expect(doc.querySelector("pre code")?.textContent).toBe(
      '  GET /account?id=1\n\n<p data-report-ready="true">日本語</p>\n',
    );
    expect(doc.querySelector("[data-report-ready]")).toBeNull();
  });
});
