/**
 * 構文木を使う穴埋めの記号の判定。@lezer/markdown を含むので、遅延読み込みするエディタと報告書のプレビューだけが読む
 */
import type { Tree } from "@lezer/common";
import { markdownParser } from "@riskarm/shared";
import { LEFTOVERS_ANYWHERE, LEFTOVERS_OUTSIDE_CODE } from "./leftover-markers";

/** コード（フェンス・字下げ・インライン）の範囲。開始位置順で重ならない */
function codeRanges(tree: Tree): [number, number][] {
  const ranges: [number, number][] = [];
  tree.iterate({
    enter(node) {
      if (node.name === "FencedCode" || node.name === "CodeBlock" || node.name === "InlineCode") {
        ranges.push([node.from, node.to]);
        return false;
      }
      return undefined;
    },
  });
  return ranges;
}

function isInRanges(ranges: [number, number][], pos: number): boolean {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const [from, to] = ranges[mid];
    if (pos < from) high = mid - 1;
    else if (pos >= to) low = mid + 1;
    else return true;
  }
  return false;
}

/**
 * Markdown の中の穴埋めの記号の一致。LEFTOVERS_OUTSIDE_CODE は一致の先頭がコードの中にあれば除く。
 * @param tree 構文木。エディタでは増分解析済みのものを渡す。省略すると必要なときだけ解析する
 */
export function findLeftoversInMarkdown(text: string, tree?: Tree): RegExpExecArray[] {
  const anywhere = LEFTOVERS_ANYWHERE.flatMap((p) => [...text.matchAll(p)]);
  const outside = LEFTOVERS_OUTSIDE_CODE.flatMap((p) => [...text.matchAll(p)]);
  // ほとんどの欄は穴埋めの記号を含まないので、解析を省く
  if (outside.length === 0) return anywhere;
  const code = codeRanges(tree ?? markdownParser.parse(text));
  return [...anywhere, ...outside.filter((m) => !isInRanges(code, m.index))];
}

export function hasLeftoverInMarkdown(markdown: string): boolean {
  return findLeftoversInMarkdown(markdown).length > 0;
}
