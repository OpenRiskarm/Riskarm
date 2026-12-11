/**
 * highlight.js の span ごとの色を、CSS Custom Highlight API の名前に対応させる（色は report-design.css の ::highlight）。
 * 同じ色の class は同じ名前にまとめる。表に無い class（hljs-subst など）は外側の span の色を使う
 */
const HIGHLIGHT_NAMES: Record<string, string> = {
  "hljs-comment": "report-code-comment",
  "hljs-quote": "report-code-comment",
  "hljs-variable": "report-code-variable",
  "hljs-template-variable": "report-code-variable",
  "hljs-tag": "report-code-variable",
  "hljs-name": "report-code-variable",
  "hljs-selector-id": "report-code-variable",
  "hljs-selector-class": "report-code-variable",
  "hljs-regexp": "report-code-variable",
  "hljs-deletion": "report-code-variable",
  "hljs-number": "report-code-number",
  "hljs-built_in": "report-code-number",
  "hljs-literal": "report-code-number",
  "hljs-type": "report-code-number",
  "hljs-params": "report-code-number",
  "hljs-meta": "report-code-number",
  "hljs-link": "report-code-number",
  "hljs-attribute": "report-code-number",
  "hljs-string": "report-code-string",
  "hljs-symbol": "report-code-string",
  "hljs-bullet": "report-code-string",
  "hljs-addition": "report-code-string",
  "hljs-title": "report-code-title",
  "hljs-section": "report-code-title",
  "hljs-keyword": "report-code-keyword",
  "hljs-selector-tag": "report-code-keyword",
};

export const REPORT_CODE_HIGHLIGHT_NAMES = [...new Set(Object.values(HIGHLIGHT_NAMES))];

const LINE_CLASS = "report-code-line";
/** 行の中の色の範囲。「名前:開始-終了」を空白で区切る。行の要素を複製・再描画しても範囲を作り直せるよう属性に残す */
const TOKENS_ATTRIBUTE = "data-code-tokens";

function highlightNameOf(text: Text, block: HTMLElement): string | undefined {
  for (let node = text.parentElement; node && node !== block; node = node.parentElement) {
    for (const name of node.classList) {
      if (HIGHLIGHT_NAMES[name]) return HIGHLIGHT_NAMES[name];
    }
  }
  return undefined;
}

/**
 * コードブロックの中身（highlight.js の span を含む）を、1 行に 1 つの span にまとめる。色は span ではなく範囲で付ける。
 * Chrome は span ごとに PDF の構造の要素を作り、Acrobat はその要素ごとに改行を入れて境目の空白を削除してコピーする。
 * 1 行を 1 つの要素にすると、Acrobat でも空白と改行を保ってコピーできる。まとめ済みのブロックは変えない
 * @example splitCodeLines(code); const ranges = codeHighlightRanges(code)
 */
export function splitCodeLines(block: HTMLElement): void {
  if (block.querySelector(`.${LINE_CLASS}`)) return;
  const lines: { text: string; tokens: string[] }[] = [{ text: "", tokens: [] }];
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const name = highlightNameOf(text, block);
    for (const [index, piece] of text.data.split("\n").entries()) {
      if (index > 0) {
        lines[lines.length - 1].text += "\n";
        lines.push({ text: "", tokens: [] });
      }
      const line = lines[lines.length - 1];
      if (name && piece) {
        line.tokens.push(`${name}:${line.text.length}-${line.text.length + piece.length}`);
      }
      line.text += piece;
    }
  }
  block.replaceChildren(
    ...lines
      .filter((line) => line.text)
      .map((line) => {
        const element = block.ownerDocument.createElement("span");
        element.className = LINE_CLASS;
        element.textContent = line.text;
        if (line.tokens.length > 0) element.setAttribute(TOKENS_ATTRIBUTE, line.tokens.join(" "));
        return element;
      }),
  );
}

/**
 * splitCodeLines でまとめた行の属性から、色の名前（REPORT_CODE_HIGHLIGHT_NAMES）ごとの範囲を作り、into に加える。
 * DOM の変更に追従させる必要が無いので StaticRange にする（live な Range が多いと DOM の変更が遅くなる）
 */
export function codeHighlightRanges(
  block: HTMLElement,
  into = new Map<string, StaticRange[]>(),
): Map<string, StaticRange[]> {
  for (const line of block.querySelectorAll<HTMLElement>(`.${LINE_CLASS}[${TOKENS_ATTRIBUTE}]`)) {
    const text = line.firstChild;
    if (!(text instanceof Text)) continue;
    for (const token of line.getAttribute(TOKENS_ATTRIBUTE)?.split(" ") ?? []) {
      const [, name, start, end] = token.match(/^([\w-]+):(\d+)-(\d+)$/) ?? [];
      if (!name) continue;
      const startOffset = Math.min(Number(start), text.length);
      const endOffset = Math.min(Number(end), text.length);
      if (startOffset >= endOffset) continue;
      const range = new StaticRange({
        startContainer: text,
        startOffset,
        endContainer: text,
        endOffset,
      });
      const ranges = into.get(name);
      if (ranges) ranges.push(range);
      else into.set(name, [range]);
    }
  }
  return into;
}

let paintScheduled = false;

/**
 * root の中のコードブロック（色分けの無いものも含む）を行ごとにまとめ、文書の中のすべてのコードの範囲を CSS.highlights に登録し直す。
 * 登録は同じタスクの中の呼び出しをまとめて 1 回にする。Highlight API の無い環境（jsdom）では行にまとめるだけにする
 */
export function highlightReportCode(root: ParentNode): void {
  for (const block of root.querySelectorAll<HTMLElement>("pre > code")) {
    splitCodeLines(block);
  }
  if (paintScheduled || typeof CSS === "undefined" || !("highlights" in CSS)) return;
  paintScheduled = true;
  queueMicrotask(() => {
    paintScheduled = false;
    const all = new Map<string, StaticRange[]>();
    for (const block of document.querySelectorAll<HTMLElement>(".report-markdown pre > code")) {
      codeHighlightRanges(block, all);
    }
    for (const name of REPORT_CODE_HIGHLIGHT_NAMES) {
      CSS.highlights.set(name, new Highlight(...(all.get(name) ?? [])));
    }
  });
}
