import { syntaxTree } from "@codemirror/language";
import { type Diagnostic, linter } from "@codemirror/lint";
import type { Tree } from "@lezer/common";
import { UPLOADING_PLACEHOLDER_PATTERN } from "./image-upload";
import { findLeftoversInMarkdown } from "./leftover-in-markdown";
import { LEFTOVER_MESSAGE } from "./leftover-markers";

export interface MarkdownIssue {
  from: number;
  to: number;
  message: string;
}

const SECRET_MESSAGE =
  "認証情報がそのまま載っている可能性があります。報告書に載せる前にマスクしてください";
const UPLOADING_MESSAGE = "アップロードが完了していない画像です。完了を待つか削除してください";

const AUTH_SCHEMES = /^(?:Bearer|Basic|Token|Digest|NTLM|Negotiate)$/i;

/** 値（キャプチャ 1）が認証情報になりうる記法。位置は d フラグの indices で取る */
const SECRET_VALUE_PATTERNS: RegExp[] = [
  /^[ \t]*(?:Proxy-)?Authorization:[ \t]*(?:(?:Bearer|Basic|Token|Digest|NTLM|Negotiate)[ \t]+)?([^\s,]+)/dgim,
  /^[ \t]*(?:X-API-Key|X-Auth-Token|X-Access-Token|Api-Key):[ \t]*(\S+)/dgim,
  // 環境変数の PWD（作業ディレクトリ）と紛れないよう、pwd は小文字だけを対象にする
  // 画像の代替テキストに書いた値は、Markdown のエスケープ（\*）を 1 文字として読み、後ろの `](url)` を含めない
  /(?<![A-Za-z])(?:[Pp]ass(?:word|wd)|PASS(?:WORD|WD)|pwd)=((?:\\[^\s]|\](?!\()|[^&\s"'`<>\]\\])+)/dg,
  /["'][A-Za-z_-]*(?:password|passwd|pwd)["'][ \t]*:[ \t]*["']([^"'\n]+)["']/dgi,
];
const COOKIE_LINE = /^[ \t]*(Set-Cookie|Cookie):([^\n]*)/gim;

/** 伏せ字（****, ●●●●, xxxx, <token>, [REDACTED], （省略） など）なら値として扱わない */
function isMasked(escaped: string): boolean {
  const value = escaped.replace(/\\(.)/g, "$1");
  return (
    /^[*＊xX•●○…._-]+$/.test(value) ||
    /^[<[{（(【]|^\$\{/.test(value) ||
    /^(?:redacted|masked|dummy)$/i.test(value) ||
    AUTH_SCHEMES.test(value)
  );
}

function secretIssues(text: string): MarkdownIssue[] {
  const issues: MarkdownIssue[] = [];
  const report = (from: number, value: string) => {
    if (value && !isMasked(value)) {
      issues.push({ from, to: from + value.length, message: SECRET_MESSAGE });
    }
  };

  for (const pattern of SECRET_VALUE_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      const [from] = m.indices?.[1] ?? [m.index];
      report(from, m[1]);
    }
  }

  for (const m of text.matchAll(COOKIE_LINE)) {
    const isSetCookie = m[1].toLowerCase() === "set-cookie";
    let offset = m.index + m[0].length - m[2].length;
    // Set-Cookie の2つ目以降は Path や HttpOnly などの属性
    const pairs = isSetCookie ? m[2].split(";").slice(0, 1) : m[2].split(";");
    for (const pair of pairs) {
      const eq = pair.indexOf("=");
      if (eq >= 0) {
        const raw = pair.slice(eq + 1);
        const value = raw.trim();
        report(offset + eq + 1 + (raw.length - raw.trimStart().length), value);
      }
      offset += pair.length + 1;
    }
  }
  return issues;
}

/**
 * @param tree 構文木。エディタでは増分解析済みのものを渡す（全文を解析し直すと大きな文書で遅い）
 */
export function findMarkdownIssues(text: string, tree?: Tree): MarkdownIssue[] {
  const issues: MarkdownIssue[] = findLeftoversInMarkdown(text, tree).map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
    message: LEFTOVER_MESSAGE,
  }));
  issues.push(...secretIssues(text));
  for (const m of text.matchAll(UPLOADING_PLACEHOLDER_PATTERN)) {
    issues.push({ from: m.index, to: m.index + m[0].length, message: UPLOADING_MESSAGE });
  }
  return issues.sort((a, b) => a.from - b.from);
}

/** 保存は妨げず、波線と一覧（Ctrl+Shift+M）で気付けるようにする */
export const markdownLinter = linter(
  (view): Diagnostic[] =>
    findMarkdownIssues(view.state.doc.toString(), syntaxTree(view.state)).map((issue) => ({
      ...issue,
      severity: "warning",
      source: "Riskarm",
    })),
  { delay: 400 },
);
