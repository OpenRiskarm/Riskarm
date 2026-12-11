import { describe, expect, it } from "vitest";
import { codeHighlightRanges, splitCodeLines } from "./report-code-highlight";

function code(html: string) {
  const pre = document.createElement("pre");
  pre.innerHTML = `<code class="hljs">${html}</code>`;
  return pre.firstElementChild as HTMLElement;
}

const texts = (ranges: StaticRange[] | undefined) =>
  ranges?.map((range) =>
    (range.startContainer as Text).data.slice(range.startOffset, range.endOffset),
  ) ?? [];

function split(block: HTMLElement) {
  splitCodeLines(block);
  return codeHighlightRanges(block);
}

describe("splitCodeLines と codeHighlightRanges", () => {
  it("色分けの span を行ごとの要素にまとめ、元の文字列を保つ", () => {
    const block = code(
      '<span class="hljs-keyword">const</span> a = <span class="hljs-string">\'x\n  y\'</span>;\n  <span class="hljs-title function_">f</span>()',
    );
    const source = block.textContent;
    const ranges = split(block);
    expect(block.textContent).toBe(source);
    expect(Array.from(block.children, (line) => line.textContent)).toEqual([
      "const a = 'x\n",
      "  y';\n",
      "  f()",
    ]);
    expect(block.querySelectorAll("[class^='hljs-']")).toHaveLength(0);
    expect(texts(ranges.get("report-code-keyword"))).toEqual(["const"]);
    // 複数の行にまたがる文字列は、行ごとの範囲に分ける
    expect(texts(ranges.get("report-code-string"))).toEqual(["'x", "  y'"]);
    expect(texts(ranges.get("report-code-title"))).toEqual(["f"]);
  });

  it("色の無い入れ子の span は、色のある外側の span の色にする", () => {
    const block = code('<span class="hljs-string">"a<span class="hljs-subst">\\b</span>"</span>');
    const ranges = split(block);
    expect(texts(ranges.get("report-code-string"))).toEqual(['"a', "\\b", '"']);
  });

  it("2 回目の呼び出しでは何も変えない", () => {
    const block = code('<span class="hljs-keyword">let</span> x');
    split(block);
    const html = block.innerHTML;
    expect(texts(split(block).get("report-code-keyword"))).toEqual(["let"]);
    expect(block.innerHTML).toBe(html);
  });
});
