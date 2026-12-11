import { describe, expect, it } from "vitest";
import { findingRefMarkdown, parseFindingRefUrl, reportFindingRefTexts } from "./finding-ref";
import { findFindingRefs } from "./markdown-syntax";

describe("finding-ref", () => {
  it("タイトルの記号と改行は、HTML や書式として読まれない形でラベルにする", () => {
    expect(findingRefMarkdown(5, "検索の <script> と a]b\\c\n__proto__")).toBe(
      "[検索の \\<script\\> と a\\]b\\\\c \\_\\_proto\\_\\_](finding:5)",
    );
  });

  it("挿入した参照は、構文の解析で同じ id とラベルとして読み戻せる", () => {
    const markdown = `前 ${findingRefMarkdown(5, "a]b\\c[d <x>")} 後`;
    expect(findFindingRefs(markdown).map(({ id, label }) => [id, label])).toEqual([
      [5, "a\\]b\\\\c\\[d \\<x\\>"],
    ]);
  });

  it("角括弧と丸括弧が並ぶタイトルも、丸括弧をエスケープして内側のリンクにしない", () => {
    expect(findingRefMarkdown(7, "[重要](仮) XSS")).toBe("[\\[重要\\]\\(仮\\) XSS](finding:7)");
  });

  it("URL は finding: と正の整数だけを参照とみなす", () => {
    expect(parseFindingRefUrl("finding:12")).toBe(12);
    expect(parseFindingRefUrl("finding:0")).toBeUndefined();
    expect(parseFindingRefUrl("finding:1x")).toBeUndefined();
    expect(parseFindingRefUrl("https://example.com/finding:1")).toBeUndefined();
  });

  it("報告書の文字は、検出と未検出を別々に 1 から数える", () => {
    const texts = reportFindingRefTexts([
      { id: 7, title: "XSS", notFound: false },
      { id: 3, title: "CSRF", notFound: false },
      { id: 9, title: "SQLi\n認証", notFound: true },
    ]);
    expect([...texts]).toEqual([
      [7, "XSS（指摘事項 1）"],
      [3, "CSRF（指摘事項 2）"],
      [9, "SQLi 認証（未検出の指摘 1）"],
    ]);
  });
});
