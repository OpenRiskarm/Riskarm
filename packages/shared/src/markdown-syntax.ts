/**
 * 構文木を使う Markdown の解析。@lezer/markdown を含むので、クライアントでは遅延読み込みするエディタと報告書のプレビューだけが読む
 * （shared は sideEffects: false なので、使わない画面のチャンクには入らない）
 */
import type { SyntaxNode, Tree } from "@lezer/common";
import {
  Emoji,
  GFM,
  parser,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  TaskList,
} from "@lezer/markdown";
import { Marked, type Token, type Tokens } from "marked";
import { hasFindingRef, parseFindingRefUrl } from "./finding-ref";
import { MARKDOWN_RENDER_OPTIONS } from "./markdown-options";

/**
 * エディタの markdownLanguage（@codemirror/lang-markdown）と同じ拡張の parser。
 * markdownLanguage が加える props は構文木の形を変えないので含めない
 */
export const markdownParser = parser.configure([GFM, Subscript, Superscript, Emoji]);

/**
 * 参照の候補を探す parser。描画（marked）でリンクになる参照を見落とさないよう、GFM から次のものを除く。
 * - Subscript: marked が取り消し線の中のリンクにする ~[x](finding:1)~ をリンクとして解析しない
 * - 文字の URL の自動リンク（Autolink）: 書式の閉じや後ろの参照まで URL に含めることがある
 * 描画でリンクにならない候補（空白を挟まずに URL の直後に書いた参照など）は、keepRendered で除く
 */
const linkParser = parser.configure([Table, TaskList, Strikethrough]);

/** 描画と同じ設定の marked。候補のうち、描画でリンクになるものを判定する */
const renderer = new Marked({ ...MARKDOWN_RENDER_OPTIONS });

export interface FindingRefRange {
  from: number;
  to: number;
  id: number;
  /** リンクの文字の Markdown（エスケープしたまま）。参照先が無いときに表示する */
  label: string;
}

interface Candidate extends FindingRefRange {
  /** インラインのリンクと自動リンクのリンク先の範囲。参照形式のリンクは定義のリンク先を使うので無い */
  url?: { from: number; to: number };
}

const toRange = ({ url: _url, ...range }: Candidate): FindingRefRange => range;

/** 参照形式のリンクのラベルの照合。大文字小文字と空白の違いを区別しない（CommonMark と同じ） */
const normalizeLinkLabel = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

/** リンク先の <> と \ のエスケープを外す（[a](<finding:1>)、[a]: finding\:1）。描画と同じ URL になる */
const linkDestination = (url: string) =>
  url.replace(/^<(.*)>$/, "$1").replace(/\\([!-/:-@[-`{-~])/g, "$1");

/** 定義の無い参照形式のリンクの角括弧を置き換える文字。記号や空白として扱われず、位置は変えない */
const LITERAL_BRACKET = "\uE000";

/** 解析し直す回数の上限。定義の無いリンクは 1 回ごとに外側へ 1 段ずつ減る */
const MAX_REPARSE = 8;

/**
 * marked と同じ構文になるよう、解析する文字を位置を変えずにそろえる。
 * - marked は CR を改行にそろえてから解析するので、CR は空白にする
 * - @lezer/markdown は「<img … />」のように / で閉じたタグだけの行を HTML のブロックとして解析しないので、/ を空白にする
 */
const normalizeForParse = (text: string) =>
  text.replace(/\r/g, " ").replace(/^( {0,3}<[A-Za-z][^<>\n]*)\/(\s*>[ \t]*)$/gm, "$1 $2");

/** 候補のリンク先に置く目印。描画のリンクの URL から、どの候補かを引く */
const CANDIDATE_MARK = "x-riskarm-ref:";

/**
 * 参照形式のリンクのラベルの照合キー。描画は引用や一覧の行頭の記号と改行の違いを除き、表の \| と角括弧のエスケープを外して読むので、
 * それらの文字を除いて比べる
 */
const labelKey = (label: string) => label.replace(/[\s>\\|]/g, "");

/**
 * 候補のうち、描画（marked）でリンクになるものだけを残す。marked は URL を空白か < まで読み、後ろの書式やコードの組も
 * それに合わせて変わる（空白を挟まずに URL の直後に書いた参照は URL の一部になる）ので、marked で字句解析して確かめる。
 * インラインのリンクと自動リンクは、リンク先を候補の番号の目印に置き換えて解析し、どの候補かを引く（目印は元のリンク先と同じく
 * 英数字と - と : だけで、空白・括弧・書式の記号を含まないので、字句解析の結果は変わらない）。
 * 参照形式のリンクは定義のリンク先を共有するので、同じ id とラベルの候補を文書の順に引く
 */
function keepRendered(text: string, candidates: Candidate[]): FindingRefRange[] {
  let tagged = "";
  let last = 0;
  candidates.forEach(({ url }, index) => {
    if (!url) return;
    const mark = `${CANDIDATE_MARK}${index}`;
    tagged += text.slice(last, url.from) + (text[url.from] === "<" ? `<${mark}>` : mark);
    last = url.to;
  });
  tagged += text.slice(last);

  const kept = new Set<Candidate>();
  let nextReference = 0;
  for (const token of renderedLinks(renderer.lexer(tagged))) {
    if (token.href.startsWith(CANDIDATE_MARK)) {
      const candidate = candidates[Number(token.href.slice(CANDIDATE_MARK.length))];
      if (candidate?.url) kept.add(candidate);
      continue;
    }
    const id = parseFindingRefUrl(token.href);
    if (id === undefined) continue;
    const key = labelKey(token.text);
    const index = candidates.findIndex(
      (candidate, i) =>
        i >= nextReference &&
        !candidate.url &&
        candidate.id === id &&
        labelKey(candidate.label) === key,
    );
    if (index === -1) continue;
    kept.add(candidates[index]);
    nextReference = index + 1;
  }
  return candidates.filter((candidate) => kept.has(candidate)).map(toRange);
}

/**
 * 描画でリンクになるトークン（文書の順）。marked の walkTokens は結果の配列をトークンごとに作り直し、
 * 長い文書でトークンの数の 2 乗の時間がかかるので、子のトークンを自分でたどる。
 * 画像の代替テキストは文字として表示するので、中のリンクは含めない
 */
function renderedLinks(tokens: readonly Token[], links: Tokens.Link[] = []): Tokens.Link[] {
  for (const token of tokens) {
    if (token.type === "image") continue;
    if (token.type === "link") {
      links.push(token as Tokens.Link);
    } else if (token.type === "table") {
      const table = token as Tokens.Table;
      for (const cell of [...table.header, ...table.rows.flat()]) renderedLinks(cell.tokens, links);
    } else if (token.type === "list") {
      renderedLinks((token as Tokens.List).items, links);
    } else if ("tokens" in token && token.tokens) {
      renderedLinks(token.tokens, links);
    }
  }
  return links;
}

/**
 * 本文の Finding の参照。画面と報告書の描画（marked）がリンクにするものと同じく、インラインのリンク（URL を <> で囲む、
 * タイトルを付ける書き方を含む）、自動リンク（<finding:1>）、参照形式のリンク（[ラベル][a] と [a]: finding:1）を対象にする。
 * コードの中と画像（代替テキストの中を含む）はリンクにならないので含まない。
 * 位置は @lezer/markdown の構文木で探し、描画でリンクになるかは marked で確かめる（keepRendered）。
 * @lezer/markdown は定義の有無にかかわらず [a] や [a][b] をリンクとして解析するが、CommonMark（marked）では定義の無いものは文字になる。
 * そこで定義の無いリンクの [ ] を同じ長さの文字に置き換えて解析し直し、[参考][XSS](finding:3) や [[重要] XSS](finding:1) の参照を見つける
 * @param tree 構文木。エディタでは入力のたびに呼ぶので、増分解析済みのものを渡す。渡したときは解析し直さず、marked でも確かめない
 *   （長い欄で入力が遅くなる。[参考][XSS](finding:3) や、空白を挟まずに URL の直後に書いた参照は、エディタの印が描画と異なる）
 */
export function findFindingRefs(text: string, tree?: Tree): FindingRefRange[] {
  // ほとんどの欄は参照を含まないので、解析を省く
  if (!hasFindingRef(text)) return [];
  const normalized = normalizeForParse(text);
  let root = tree ?? linkParser.parse(normalized);
  const slice = (node: SyntaxNode) => text.slice(node.from, node.to);

  // 参照形式のリンクの定義。同じラベルが複数あれば最初の定義を使う
  const definitions = new Map<string, string>();
  root.iterate({
    enter(node) {
      if (node.name !== "LinkReference") return undefined;
      const label = node.node.getChild("LinkLabel");
      const url = node.node.getChild("URL");
      const key = label && normalizeLinkLabel(slice(label).slice(1, -1));
      if (key && url && !definitions.has(key)) definitions.set(key, linkDestination(slice(url)));
      return false;
    },
  });

  let source = normalized;
  for (let pass = 0; ; pass++) {
    const candidates: Candidate[] = [];
    // 定義の無い参照形式のリンクの、ラベルを囲む [ と ] の位置
    const literalBrackets: number[] = [];
    root.iterate({
      enter(node) {
        if (node.name === "InlineCode" || node.name === "HTMLTag") return false;
        if (node.name === "Autolink") {
          const url = node.node.getChild("URL");
          const id = url ? parseFindingRefUrl(slice(url)) : undefined;
          if (url && id !== undefined) {
            candidates.push({
              from: node.from,
              to: node.to,
              id,
              label: slice(url),
              url: { from: url.from, to: url.to },
            });
          }
          return false;
        }
        if (node.name !== "Link" && node.name !== "Image") return undefined;
        // 画像の始まりの印は ![ なので、[ の位置は印の終わりの前
        const [open, close] = node.node.getChildren("LinkMark");
        if (!open || !close) return false;
        const label = text.slice(open.to, close.from);
        // エディタの構文木ではラベルの中の URL やメールアドレスも URL として解析されるので、] より後ろの URL だけを見る
        const afterLabel = (name: string) =>
          node.node.getChildren(name).find((child) => child.from >= close.to);
        const url = afterLabel("URL");
        // [ラベル][a] は a、[ラベル][] と [ラベル] はラベルで定義を引く
        const reference = afterLabel("LinkLabel");
        const referenceKey =
          reference && slice(reference) !== "[]" ? slice(reference).slice(1, -1) : label;
        const destination = url
          ? linkDestination(slice(url))
          : definitions.get(normalizeLinkLabel(referenceKey));
        if (!url && destination === undefined) {
          // 文字の [ ] なので、中や後ろ（[参考][XSS] の [XSS]、![図][XSS] の [XSS]）は解析し直して調べる
          literalBrackets.push(open.to - 1, close.from);
          return false;
        }
        // 画像の代替テキストは文字として表示するので、中のリンクは参照にならない
        if (node.name === "Image") return false;
        const id = destination === undefined ? undefined : parseFindingRefUrl(destination);
        if (id !== undefined) {
          candidates.push({
            from: node.from,
            to: node.to,
            id,
            label,
            url: url && { from: url.from, to: url.to },
          });
        }
        return false;
      },
    });
    if (tree) return candidates.map(toRange);
    if (literalBrackets.length === 0 || pass === MAX_REPARSE) return keepRendered(text, candidates);
    // 構文木の位置は UTF-16 の単位なので、その単位で置き換える
    const chars = source.split("");
    for (const pos of literalBrackets) chars[pos] = LITERAL_BRACKET;
    source = chars.join("");
    root = linkParser.parse(source);
  }
}

/** 自動リンクの始まり。: や . や @ の前に \ を置くと、表示は変わらずに自動リンクにならない */
const AUTOLINK_START = /(?:https?|ftp|mailto):|www\.|@/gi;

/** 自動リンクを作らない範囲。コードと HTML の中では \ がそのまま表示され、リンクの中はリンクのまま残す */
const KEEP_AS_IS = new Set([
  "InlineCode",
  "FencedCode",
  "CodeBlock",
  "HTMLBlock",
  "HTMLTag",
  "Comment",
  "Link",
  "Autolink",
  "Image",
]);

/**
 * 文字として書き出す Markdown の中の自動リンク（https://…、ftp://…、www.…、メールアドレス）を、リンクにならない形にする。
 * 自動リンクの中では \ のエスケープが効かないので、リンクの文字のときにエスケープした記号が \ ごと URL に入る。
 * リンクの文字の中ではリンクにならなかった URL を、外に出しても同じく文字として表示するために使う
 */
export function disableAutolinks(markdown: string): string {
  const keep: [number, number][] = [];
  linkParser.parse(normalizeForParse(markdown)).iterate({
    enter(node) {
      if (!KEEP_AS_IS.has(node.name)) return undefined;
      keep.push([node.from, node.to]);
      return false;
    },
  });
  return markdown.replace(AUTOLINK_START, (match, offset: number) => {
    const at = offset + match.length - 1;
    // 既にエスケープした記号（\@）はそのまま
    if (markdown[at - 1] === "\\" || keep.some(([from, to]) => at >= from && at < to)) return match;
    // 最後の文字（: . @）の前に置く
    return `${match.slice(0, -1)}\\${match.slice(-1)}`;
  });
}
