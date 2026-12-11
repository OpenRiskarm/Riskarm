import { decodeHTMLStrict } from "entities";
import { Marked, type Token, type Tokens } from "marked";
import { parseFindingRefUrl } from "./finding-ref";
import { MARKDOWN_RENDER_OPTIONS } from "./markdown-options";

/** 描画と同じ設定の marked。lexer は options に書き込むので複製して渡す */
const marked = new Marked({ ...MARKDOWN_RENDER_OPTIONS });

const LIST_INDENT = "  ";

/** 生の HTML。画面に出ないコメントは除き、<br> は改行にし、ほかのタグは文字のまま残す */
const htmlText = (html: string) =>
  html.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<br\s*\/?>/gi, "\n");

function inline(tokens: readonly Token[], refTexts: ReadonlyMap<number, string>): string {
  return tokens
    .map((token) => {
      switch (token.type) {
        case "text":
          // 画面と同じく、; で終わる実体参照だけを戻す（URL の &para= などはそのまま）
          return "tokens" in token && token.tokens
            ? inline(token.tokens, refTexts)
            : decodeHTMLStrict(token.text);
        case "escape":
        case "codespan":
          return token.text;
        case "br":
          return "\n";
        case "html":
          return htmlText(token.text);
        case "image":
          return "";
        case "link": {
          const id = parseFindingRefUrl(token.href);
          const ref = id === undefined ? undefined : refTexts.get(id);
          if (ref !== undefined) return ref;
          // 自動リンク（<https://…> と文字の URL）の文字は書いたままの URL で、実体参照を戻さない
          return token.raw.startsWith("[") ? inline(token.tokens ?? [], refTexts) : token.text;
        }
        default:
          return "tokens" in token && token.tokens ? inline(token.tokens, refTexts) : "";
      }
    })
    .join("");
}

function list(token: Tokens.List, refTexts: ReadonlyMap<number, string>): string[] {
  const start = typeof token.start === "number" ? token.start : 1;
  return token.items.flatMap((item, i) => {
    const task = item.task ? `[${item.checked ? "x" : " "}] ` : "";
    const marker = `${token.ordered ? `${start + i}. ` : "・"}${task}`;
    const lines = blocks(
      item.tokens.filter((child) => child.type !== "checkbox"),
      refTexts,
    );
    const [first = "", ...rest] = lines;
    return [`${marker}${first}`, ...rest.map((line) => `${LIST_INDENT}${line}`)];
  });
}

/** ブロックを平文の行にする */
function blocks(tokens: readonly Token[], refTexts: ReadonlyMap<number, string>): string[] {
  return tokens.flatMap((token): string[] => {
    switch (token.type) {
      case "code":
        return token.text.split("\n");
      case "list":
        return list(token as Tokens.List, refTexts);
      case "table": {
        const table = token as Tokens.Table;
        return [table.header, ...table.rows]
          .map((row) => row.map((cell) => inline(cell.tokens, refTexts)).join(" | "))
          .filter((line) => line.replace(/\|/g, "").trim() !== "");
      }
      case "html":
        return htmlText(token.text)
          .split("\n")
          .filter((line) => line.trim() !== "");
      case "blockquote":
        return blocks(token.tokens ?? [], refTexts);
      case "space":
      case "hr":
      case "def":
        return [];
      default:
        // 空行はコードの中だけに残す
        return (
          "tokens" in token && token.tokens
            ? inline(token.tokens, refTexts)
            : "text" in token
              ? String(token.text)
              : ""
        )
          .split("\n")
          .filter((line) => line.trim() !== "");
    }
  });
}

/**
 * 本文の Markdown を、表のセルに入れる平文にする。画像とリンクの定義は除き、リンクは文字にする。
 * HTML のタグは診断の再現の例（<script> など）でもあるので、<br> 以外は文字のまま残す。
 * @param refTexts Finding の参照（finding:ID）を置き換える文字。reportFindingRefTexts の値
 */
export function markdownToPlainText(
  markdown: string,
  refTexts: ReadonlyMap<number, string> = new Map(),
): string {
  return (
    blocks(marked.lexer(markdown), refTexts)
      .map((line) => line.trimEnd())
      .join("\n")
      // 先頭のコードの字下げを残すため、前後の空行だけを除く
      .replace(/^\n+|\n+$/g, "")
  );
}
