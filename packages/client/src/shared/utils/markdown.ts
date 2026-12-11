import { MARKDOWN_RENDER_OPTIONS, parseFindingRefUrl } from "@riskarm/shared";
import DOMPurify from "dompurify";
import type { HLJSApi } from "highlight.js";
import commonHljs from "highlight.js/lib/common";
import http from "highlight.js/lib/languages/http";
// コードブロックはどちらのテーマでも明るい背景（--color-code-block-surface）なので、ライト用の配色を共通で使う
import "highlight.js/styles/a11y-light.css";
import { marked } from "marked";
import { useSyncExternalStore } from "react";

// 診断の HTTP リクエスト・レスポンスを色付けするため、共通の言語（lib/common）に http を加える
commonHljs.registerLanguage("http", http);
/** 言語の指定が無いコードブロックの自動判定は、全言語を読み込んだ後も共通の言語に限る（ほかのブロックの有無で結果を変えない） */
const AUTO_DETECT_LANGUAGES = commonHljs.listLanguages();

/**
 * 最初は共通の言語だけで色付けする。共通の言語に無い言語のコードブロックがあったら、全言語の highlight.js を
 * 別のチャンクから読み込み、読み込み後に差し替える。js・ps1 などの別名から言語のファイルを引く表は
 * 各言語のファイルの中にしか無いので、言語ごとには読み込まない
 */
let hljs: HLJSApi = commonHljs;
interface HighlighterSnapshot {
  /** 全言語の highlight.js を読み込み中 */
  loading: boolean;
  /** 全言語の highlight.js を読み込めなかった。報告書は PDF にしない（色付けの無いコードを顧客に渡さない） */
  failed: boolean;
  /** 読み込みが終わるたびに増える。描画し直す合図に使う */
  version: number;
}

let snapshot: HighlighterSnapshot = { loading: false, failed: false, version: 0 };
let fullLoadStarted = false;
const listeners = new Set<() => void>();

function setSnapshot(next: HighlighterSnapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getHighlighterSnapshot(): HighlighterSnapshot {
  return snapshot;
}

/** 全言語の highlight.js を読み込んだら描画し直すために購読する */
export function useMarkdownHighlighter(): HighlighterSnapshot {
  return useSyncExternalStore(subscribe, getHighlighterSnapshot);
}

/**
 * 描画中に呼ばれるので、開始の通知は描画が終わってから行う。
 * 最初の描画で始まった読み込みは、ReportRoot が子の描画の後の effect で読み取る
 */
function loadAllLanguages() {
  if (fullLoadStarted) return;
  fullLoadStarted = true;
  snapshot = { ...snapshot, loading: true };
  queueMicrotask(() => setSnapshot(snapshot));
  // 読み込んだ値を使う。highlight.js は全言語版を副作用の無いモジュールとしているので、値を使わないとビルドで中身が消える
  import("highlight.js").then(
    ({ default: fullHljs }) => {
      fullHljs.configure({ languages: AUTO_DETECT_LANGUAGES });
      hljs = fullHljs;
      setSnapshot({ loading: false, failed: false, version: snapshot.version + 1 });
    },
    (error: unknown) => {
      console.error("コードブロックの言語の読み込みに失敗しました", error);
      setSnapshot({ loading: false, failed: true, version: snapshot.version + 1 });
    },
  );
}

/** highlight.js が class から言語名を取り出す規則と、色付けしない指定（languageDetectRe / noHighlightRe と同じ） */
const LANGUAGE_CLASS = /\blang(?:uage)?-([\w-]+)\b/i;
const NO_HIGHLIGHT = /^no-?highlight$/i;

function highlightCodeBlock(block: HTMLElement) {
  const language = block.className.match(LANGUAGE_CLASS)?.[1];
  if (language && !NO_HIGHLIGHT.test(language) && !hljs.getLanguage(language)) {
    // 読み込みは 1 度だけ。全言語にも無い言語は色付けしない（highlight.js に渡すと警告が出る）
    loadAllLanguages();
    return;
  }
  hljs.highlightElement(block);
}

/** Finding の参照（`[ラベル](finding:123)`）のリンク先と文字。解決できなければ undefined */
export type FindingRefResolver = (id: number) => { href: string; text: string } | undefined;

/** Markdown を HTML にする関数（renderMarkdown・renderStepMarkdown）。見出しのレベルと参照の解決は、描画する部品から渡す */
export type MarkdownRender = (
  content: string,
  topHeadingLevel?: number,
  resolveFindingRef?: FindingRefResolver,
) => string;

/**
 * Markdown のリンクから作った参照の目印。出力前の警告と Markdown の書き出しでは構文を解析して参照を探すので、
 * それで見つからない本文の HTML の <a href="finding:…"> は参照にしない（サニタイズで URL が除かれる）
 */
const FINDING_REF_MARK = "riskarm-finding-ref:";
marked.use({
  // walkTokens はトークンごとに結果の配列を作り直し、長い本文でトークンの数の 2 乗の時間がかかるので、リンクの描画で目印を付ける。
  // false を返すと、目印を付けた href で既定のリンクの描画を行う
  renderer: {
    link(token) {
      if (parseFindingRefUrl(token.href) !== undefined) token.href = FINDING_REF_MARK + token.href;
      return false;
    },
  },
});

/**
 * Finding の参照を、解決できればそのリンクに、できなければラベルの文字にする。
 * finding: の URL はサニタイズで除かれるので、その前に置き換える
 */
function linkFindingRefs(doc: Document, resolve: FindingRefResolver | undefined) {
  for (const link of doc.body.querySelectorAll("a")) {
    const href = link.getAttribute("href") ?? "";
    if (!href.startsWith(FINDING_REF_MARK)) continue;
    const id = parseFindingRefUrl(href.slice(FINDING_REF_MARK.length));
    if (id === undefined) continue;
    const target = resolve?.(id);
    if (!target) {
      link.replaceWith(...link.childNodes);
      continue;
    }
    link.setAttribute("href", target.href);
    link.setAttribute("data-finding-ref", String(id));
    link.removeAttribute("title");
    link.textContent = target.text;
  }
}

/**
 * 本文の見出しを、置かれた場所のレベル（topLevel）から始まるように下げる。h6 で止める。
 * 見た目は元のレベルで決めるので、元のレベルを data-markdown-heading に残す
 */
function shiftHeadings(doc: Document, topLevel: number) {
  for (const heading of doc.body.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const level = Number(heading.tagName.slice(1));
    const shifted = doc.createElement(`h${Math.min(level + topLevel - 1, 6)}`);
    for (const { name, value } of heading.attributes) shifted.setAttribute(name, value);
    shifted.setAttribute("data-markdown-heading", String(level));
    shifted.append(...heading.childNodes);
    heading.replaceWith(shifted);
  }
}

/** 空白だけの文字を除いた子が画像 1 枚だけなら、その画像 */
function soleImage(nodes: ChildNode[]): HTMLImageElement | null {
  const visible = nodes.filter(
    (node) => node.nodeType !== Node.TEXT_NODE || node.textContent?.trim(),
  );
  return visible.length === 1 && visible[0] instanceof HTMLImageElement ? visible[0] : null;
}

/** 画像だけの行なら、figure に入れる要素（画像、またはリンク付きの画像のリンク）と画像 */
function imageLine(line: ChildNode[]): { content: Element; image: HTMLImageElement } | null {
  const image = soleImage(line);
  if (image) return { content: image, image };
  const link = line.find((node) => node instanceof HTMLAnchorElement);
  const linkedImage = link && soleImage(Array.from(link.childNodes));
  return linkedImage && soleImage(line.map((node) => (node === link ? linkedImage : node)))
    ? { content: link, image: linkedImage }
    : null;
}

function imageFigure(
  doc: Document,
  { content, image }: { content: Element; image: HTMLImageElement },
): HTMLElement {
  const figure = doc.createElement("figure");
  figure.append(content);
  const caption = image.alt.trim();
  if (caption) {
    const figcaption = doc.createElement("figcaption");
    figcaption.textContent = caption;
    figure.append(figcaption);
    // 読み上げで同じ文を二度読ませない。figure の名前は figcaption から付く。
    // リンク付きの画像は代替テキストがリンクの名前になるので残す
    if (content === image) image.alt = "";
  }
  return figure;
}

/** 空白（&nbsp; を除く）だけの行。&nbsp; だけの行は間隔のために書いたものなので空とみなさない */
function isEmptyLine(line: ChildNode[]): boolean {
  return line.every(
    (node) => node.nodeType === Node.TEXT_NODE && !/[^ \t\r\n]/.test(node.textContent ?? ""),
  );
}

/**
 * <br> で区切った行のうち、画像だけの行を figure にし、残りの文章の行を wrapText でまとめ直す。
 * 画像との間は余白で空くので、画像に接する空の行は除く（上下で同じ見た目にする）。画像の行が無ければ null
 */
function regroupImageLines(
  doc: Document,
  nodes: ChildNode[],
  wrapText: (lines: ChildNode[][]) => Node[],
): Node[] | null {
  const lines: ChildNode[][] = [[]];
  for (const node of nodes) {
    if (node instanceof HTMLBRElement) lines.push([]);
    else lines[lines.length - 1].push(node);
  }
  if (!lines.some(imageLine)) return null;

  const result: Node[] = [];
  let textLines: ChildNode[][] = [];
  const flushText = () => {
    while (textLines.length > 0 && isEmptyLine(textLines[0])) textLines.shift();
    while (textLines.length > 0 && isEmptyLine(textLines[textLines.length - 1])) textLines.pop();
    if (textLines.length > 0) result.push(...wrapText(textLines));
    textLines = [];
  };
  for (const line of lines) {
    const image = imageLine(line);
    if (!image) {
      textLines.push(line);
      continue;
    }
    flushText();
    result.push(imageFigure(doc, image));
  }
  flushText();
  return result;
}

/** 行を <br> でつないだ並び */
function joinLines(doc: Document, lines: ChildNode[][]): Node[] {
  return lines.flatMap((line, index) => (index > 0 ? [doc.createElement("br"), ...line] : line));
}

/** リストの項目の中で、文章の行の並びを終わらせる要素（入れ子のリストなど） */
const BLOCK_TAGS = new Set(["P", "UL", "OL", "PRE", "BLOCKQUOTE", "TABLE", "FIGURE", "HR", "DIV"]);
const isBlock = (node: ChildNode) =>
  node instanceof HTMLElement && (BLOCK_TAGS.has(node.tagName) || /^H[1-6]$/.test(node.tagName));

/**
 * 画像だけの行（リンク付きの画像を含む）を figure にし、代替テキストを画像の下のキャプションにする。代替テキストが空ならキャプションは付けない。
 * 改行は <br> になり、文章と続けて書いた画像の行も 1 つの段落に入るので、段落を行ごとに分けて組み直す。
 * 項目の間に空行の無いリストは、項目の中に段落を作らず文章と画像を直接置くので、項目の先頭の文章の行も同じく組み直す
 * （文章は段落にせず、リストの行間のままにする）。文章の途中の画像はそのまま（figure は段落の中に置けない）
 */
function captionImages(doc: Document) {
  for (const paragraph of doc.body.querySelectorAll("p")) {
    const regrouped = regroupImageLines(doc, Array.from(paragraph.childNodes), (lines) => {
      const text = doc.createElement("p");
      text.append(...joinLines(doc, lines));
      return [text];
    });
    if (regrouped) paragraph.replaceWith(...regrouped);
  }
  for (const item of doc.body.querySelectorAll("li")) {
    const children = Array.from(item.childNodes);
    const blockIndex = children.findIndex(isBlock);
    const inline = blockIndex < 0 ? children : children.slice(0, blockIndex);
    const regrouped = regroupImageLines(doc, inline, (lines) => joinLines(doc, lines));
    if (!regrouped) continue;
    // 画像は figure へ移っているので、項目の直下に残っている元の行だけを除いてから並べ直す
    for (const node of inline) if (node.parentNode === item) node.remove();
    item.prepend(...regrouped);
  }
}

/**
 * Markdown を表示用の HTML にする。
 * 本文はユーザー入力なので、必ずこの関数を通して（＝サニタイズして）描画する。
 * 結果は全言語の highlight.js の読み込みで変わるので、描画する部品は useMarkdownHighlighter の version で描画し直す。
 * topHeadingLevel は本文の `#` を描くレベル（置かれた節の見出しの 1 つ下）。部品は SectionHeadingLevelContext から渡す。
 * resolveFindingRef が無いときと解決できない参照は、ラベルの文字だけにする
 */
export function renderMarkdown(
  content: string,
  topHeadingLevel = 1,
  resolveFindingRef?: FindingRefResolver,
): string {
  if (!content) return "";
  try {
    // 入力欄での改行をそのまま改行として見せる（breaks）。参照の判定（findFindingRefs）も同じ設定で字句解析する
    const rawHtml = marked.parse(content, { async: false, ...MARKDOWN_RENDER_OPTIONS }) as string;
    const doc = new DOMParser().parseFromString(rawHtml, "text/html");
    for (const block of doc.querySelectorAll<HTMLElement>("pre code")) {
      highlightCodeBlock(block);
    }
    shiftHeadings(doc, topHeadingLevel);
    // 参照のリンクは文字にするので、リンク付きの画像の行を図にする前に置き換える
    linkFindingRefs(doc, resolveFindingRef);
    captionImages(doc);
    return DOMPurify.sanitize(doc.body.innerHTML);
  } catch (error) {
    // Markdown として解釈できなくても、本文そのものは表示する
    console.error("Markdown の描画に失敗しました", error);
    return DOMPurify.sanitize(content);
  }
}

/**
 * 再現手順1件分を描画する。番号は外側の <ol> が振るので、
 * 先頭の手書き番号（「1. 〜」）は入れ子リストにせず文字のまま残す。
 */
export function renderStepMarkdown(
  step: string,
  topHeadingLevel?: number,
  resolveFindingRef?: FindingRefResolver,
): string {
  return renderMarkdown(
    step.replace(/^(\s*\d+)\.(\s)/, "$1\\.$2"),
    topHeadingLevel,
    resolveFindingRef,
  );
}
