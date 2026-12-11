import { Document, isScalar, parse, Scalar, visit } from "yaml";

/**
 * 同期先の 1 件のファイル。meta は frontmatter（YAML）、body は区切りの行で分けた本文。
 * body の値は Markdown として解釈せず、文字列のまま往復する。文字列の配列は区切りを項目ごとに繰り返す
 */
export interface RecordFile {
  meta: Record<string, unknown>;
  body: Record<string, string | string[]>;
}

const FENCE = "---\n";
const markerOf = (name: string) => `<!-- riskarm:${name} -->`;
const MARKER_LINE = /^<!-- riskarm:([A-Za-z]+) -->$/;

/** 空白だけの行。YAML のブロック形式で書くと、行の空白が読み戻せない */
const BLANK_LINE = /(^|\n)[ \t]+(\n|$)/;

/** YAML にする。値をそのまま読み戻せる書き方を選ぶ */
function stringifyYaml(value: unknown): string {
  const document = new Document(value);
  visit(document, {
    Scalar(_key, node) {
      if (isScalar(node) && typeof node.value === "string" && BLANK_LINE.test(node.value)) {
        node.type = Scalar.QUOTE_DOUBLE;
      }
    },
  });
  // lineWidth: 0 で長い文字列を折り返さない（折り返しの位置で差分が変わる）
  return document.toString({ lineWidth: 0 });
}

const hasMarkerLine = (value: string) => value.split("\n").some((line) => MARKER_LINE.test(line));

/**
 * ファイルの文字列にする。区切りと同じ形の行を含む値は、本文に書くと読み戻せないので frontmatter に書く
 *
 * @example
 * serializeRecordFile({ meta: { id: 1, title: "XSS" }, body: { description: "説明" } })
 * // ---\nid: 1\ntitle: XSS\n---\n<!-- riskarm:description -->\n説明\n
 */
export function serializeRecordFile({ meta, body }: RecordFile): string {
  const frontmatter: Record<string, unknown> = { ...meta };
  const sections: string[] = [];
  for (const [name, value] of Object.entries(body)) {
    const values = typeof value === "string" ? [value] : value;
    if (values.some(hasMarkerLine)) {
      frontmatter[name] = value;
      continue;
    }
    for (const item of values) {
      sections.push(`${markerOf(name)}\n${item}\n`);
    }
  }
  return `${FENCE}${stringifyYaml(frontmatter)}${FENCE}${sections.join("")}`;
}

/**
 * ファイルの文字列を読む。本文の値は、区切りが 1 つなら文字列、2 つ以上なら配列にする
 * （区切りが 1 つの配列と文字列の区別は、項目の定義を持つ呼び出し側が付ける）
 */
export function parseRecordFile(text: string): RecordFile {
  if (!text.startsWith(FENCE)) {
    throw new Error("frontmatter がありません。1 行目を --- にしてください");
  }
  const end = text.indexOf(`\n${FENCE}`, FENCE.length - 1);
  if (end === -1) {
    throw new Error("frontmatter が閉じていません。--- の行で閉じてください");
  }
  let meta: unknown;
  try {
    meta = parse(text.slice(FENCE.length, end + 1));
  } catch (error) {
    throw new Error(`frontmatter を YAML として読めません: ${(error as Error).message}`, {
      cause: error,
    });
  }
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) {
    throw new Error("frontmatter は「キー: 値」の形にしてください");
  }

  const body: Record<string, string | string[]> = {};
  let current: { name: string; lines: string[] } | undefined;
  const close = () => {
    if (!current) return;
    // 値の後ろに書いた改行 1 つを除く。最後の値は、編集で改行が無くなっていてもそのまま読む
    const value = current.lines.join("\n");
    const existing = body[current.name];
    body[current.name] =
      existing === undefined
        ? value
        : [...(typeof existing === "string" ? [existing] : existing), value];
  };
  const lines = text.slice(end + 1 + FENCE.length).split("\n");
  // 最後の改行の後ろの空の要素は、値の後ろに書いた改行にあたる
  if (lines.at(-1) === "") lines.pop();
  for (const line of lines) {
    const marker = MARKER_LINE.exec(line);
    if (marker) {
      close();
      current = { name: marker[1] as string, lines: [] };
    } else if (current) {
      current.lines.push(line);
    } else {
      throw new Error(`区切りの行（${markerOf("項目名")}）より前に本文があります: ${line}`);
    }
  }
  close();
  return { meta: meta as Record<string, unknown>, body };
}
