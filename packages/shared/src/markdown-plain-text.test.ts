import { describe, expect, it } from "vitest";
import { markdownToPlainText } from "./markdown-plain-text";

describe("markdownToPlainText", () => {
  it("書式の記号を除き、エスケープと実体参照を元の文字に戻す", () => {
    expect(markdownToPlainText("**強調** と _斜体_ \\* a &amp; b ~~消し~~")).toBe(
      "強調 と 斜体 * a & b 消し",
    );
  });

  it("段落の間と段落内の改行、<br> を改行にし、コードの外の空行を除く", () => {
    expect(markdownToPlainText("# 見出し\n\n一行目\n二行目<br><br>三行目\n\n\n\n> 引用")).toBe(
      "見出し\n一行目\n二行目\n三行目\n引用",
    );
  });

  it("一覧は番号の開始値を保ち、箇条書きは・で、入れ子を字下げする", () => {
    expect(markdownToPlainText("3. 一\n   - 入れ子\n4. 二\n\n- [x] 済み\n- [ ] 未")).toBe(
      "3. 一\n  ・入れ子\n4. 二\n・[x] 済み\n・[ ] 未",
    );
  });

  it("コードは中身をそのまま残し、実体参照を戻さない", () => {
    expect(markdownToPlainText("`a&amp;b` と\n\n```\nPOST / HTTP/1.1\n\n  name='\n```")).toBe(
      "a&amp;b と\nPOST / HTTP/1.1\n\n  name='",
    );
  });

  it("HTML のタグは文字のまま残す", () => {
    expect(markdownToPlainText("family=<script>alert(0)</script>")).toBe(
      "family=<script>alert(0)</script>",
    );
  });

  it("画像とリンクの定義を除き、リンクは文字にする", () => {
    expect(
      markdownToPlainText("![図](a.png)[公式](https://example.com) [b]\n\n[b]: https://b"),
    ).toBe("公式 b");
  });

  it("Finding の参照は置き換える文字にし、無ければリンクの文字にする", () => {
    const refs = new Map([[3, "XSS（指摘事項 2）"]]);
    expect(markdownToPlainText("[旧題](finding:3) と [消えた](finding:9)", refs)).toBe(
      "XSS（指摘事項 2） と 消えた",
    );
  });

  it("表は行ごとにセルを | で区切る", () => {
    expect(markdownToPlainText("|a|b|\n|-|-|\n|1|2|")).toBe("a | b\n1 | 2");
  });

  it("セミコロンの無い名前は実体参照として扱わず、URL の文字はそのまま残す", () => {
    expect(markdownToPlainText("GET /?id=1&para=2&copy=3 a &amp b")).toBe(
      "GET /?id=1&para=2&copy=3 a &amp b",
    );
    expect(markdownToPlainText("<https://a.com/?a=1&amp;b=2> https://b.com/?c&para=1")).toBe(
      "https://a.com/?a=1&amp;b=2 https://b.com/?c&para=1",
    );
  });

  it("生の HTML の後の実体参照も戻し、HTML のコメントは除く", () => {
    expect(markdownToPlainText("a <pre>x &amp; y</pre> b <!-- 非表示 --> c")).toBe(
      "a <pre>x & y</pre> b  c",
    );
  });

  it("先頭のコードの字下げを残し、表の空の行を除く", () => {
    expect(markdownToPlainText("```\n  一行目\n二行目\n```")).toBe("  一行目\n二行目");
    expect(markdownToPlainText("|a|\n|-|\n| |\n|b|")).toBe("a\nb");
  });
});
