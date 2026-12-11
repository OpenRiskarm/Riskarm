import { escapeMarkdownPunctuation } from "./markdown-escape";

/**
 * 本文から同じドメインの別の Finding を指す参照。Markdown のリンクとして `[ラベル](finding:123)` と書く。
 * 報告書の番号はリスクの順で毎回振り直すので保存せず、表示のたびに id から今のタイトルと番号を引く
 */
const FINDING_REF_URL = /^finding:([1-9]\d*)$/;

/** リンクの URL が参照なら、指している Finding の id */
export function parseFindingRefUrl(url: string): number | undefined {
  const match = FINDING_REF_URL.exec(url);
  return match ? Number(match[1]) : undefined;
}

/**
 * 参照の Markdown。ラベルは挿入した時点のタイトルで、リンクの文字として読める形にする。
 * タイトルの記号（XSS の題名の <script> など）が HTML や書式として読まれないようエスケープし、改行は空白にする。
 * 丸括弧もエスケープする。marked はリンクの文字の \[ \] を戻してから解析するので、[重要](仮) のようなタイトルが
 * 内側のリンクになり、参照がリンクにならない
 */
export function findingRefMarkdown(id: number, title: string): string {
  const label = escapeMarkdownPunctuation(title.replace(/\s+/g, " ")).replace(/[()]/g, "\\$&");
  return `[${label}](finding:${id})`;
}

/** 参照を含みうるか。ほとんどの本文は参照を含まないので、構文の解析や候補の読み込みの前にこれで判定する */
export function hasFindingRef(markdown: string): boolean {
  // リンク先は \ でエスケープした : も描画で : に戻る
  return /finding\\?:[1-9]/.test(markdown);
}

/** 報告書の見出しの番号の呼び方。番号は検出と未検出で別々に 1 から振る */
export function findingNumberLabel(notFound: boolean, number: number | string): string {
  return `${notFound ? "未検出の指摘" : "指摘事項"} ${number}`;
}

/**
 * ドメインの報告書で参照を置き換える文字（「タイトル（指摘事項 3）」）。
 * findings は報告書の並び順で渡す。番号は報告書の見出しと同じく、検出と未検出を別々に数える
 */
export function reportFindingRefTexts(
  findings: readonly { id: number; title: string; notFound: boolean }[],
): Map<number, string> {
  let found = 0;
  let notFound = 0;
  return new Map(
    findings.map((finding) => {
      const number = finding.notFound ? ++notFound : ++found;
      // 改行を含むタイトルでも、置き換えた先の表や見出しの行を分けない
      const title = finding.title.replace(/\s+/g, " ");
      return [finding.id, `${title}（${findingNumberLabel(finding.notFound, number)}）`];
    }),
  );
}
