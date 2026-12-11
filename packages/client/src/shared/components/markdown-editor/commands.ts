import { EditorSelection, type Line, type StateCommand } from "@codemirror/state";

/** `*` は `**`（太字）と文字を共有するので、奇数個のときだけ斜体が付いているとみなす */
function hasMarker(marker: string, run: number): boolean {
  return marker === "*" ? run % 2 === 1 : run >= marker.length;
}

function countRun(text: string, char: string, fromEnd: boolean): number {
  let n = 0;
  while (n < text.length && text[fromEnd ? text.length - 1 - n : n] === char) n++;
  return n;
}

/**
 * 選択範囲を `marker` で囲む。既に囲まれていれば（マーカーごと選択していても）外す。
 * 太字・斜体・取消線・インラインコードで共用する。
 */
export const wrapSelection =
  (marker: string): StateCommand =>
  ({ state, dispatch }) => {
    const len = marker.length;
    const char = marker[0];
    const tr = state.changeByRange((range) => {
      const selected = state.sliceDoc(range.from, range.to);
      const innerRun = Math.min(countRun(selected, char, false), countRun(selected, char, true));
      if (selected.length > 2 * len && hasMarker(marker, innerRun)) {
        return {
          changes: { from: range.from, to: range.to, insert: selected.slice(len, -len) },
          range: EditorSelection.range(range.from, range.to - 2 * len),
        };
      }
      const outerRun = Math.min(
        countRun(state.sliceDoc(Math.max(0, range.from - 16), range.from), char, true),
        countRun(state.sliceDoc(range.to, range.to + 16), char, false),
      );
      if (hasMarker(marker, outerRun)) {
        return {
          changes: [
            { from: range.from - len, to: range.from },
            { from: range.to, to: range.to + len },
          ],
          range: EditorSelection.range(range.from - len, range.to - len),
        };
      }
      return {
        changes: [
          { from: range.from, insert: marker },
          { from: range.to, insert: marker },
        ],
        range: EditorSelection.range(range.from + len, range.to + len),
      };
    });
    dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input" }));
    return true;
  };

/** 行頭の字下げと、既に付いているブロック記法（見出し・引用・リスト） */
const BLOCK_PREFIX = /^(\s*)(#{1,6} |> |[-*+] \[[ xX]\] |[-*+] |\d+\. )?/;

type PrefixKind = "heading" | "quote" | "task" | "bullet" | "ordered";

function kindOf(prefix: string): PrefixKind {
  if (prefix.startsWith("#")) return "heading";
  if (prefix.startsWith(">")) return "quote";
  if (/^[-*+] \[/.test(prefix)) return "task";
  if (/^\d/.test(prefix)) return "ordered";
  return "bullet";
}

/** 同じ記法が付いているか。見出しはレベルまで一致したときだけ「同じ」とする */
function isSamePrefix(existing: string, prefix: string): boolean {
  const kind = kindOf(prefix);
  if (kindOf(existing) !== kind) return false;
  return kind === "heading" ? existing === prefix : true;
}

function selectedLines(state: Parameters<StateCommand>[0]["state"]): Line[] {
  const lines = new Map<number, Line>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    let last = state.doc.lineAt(range.to).number;
    // 行全体を選ぶと次の行頭で終わるので、その行は含めない
    if (!range.empty && last > first && state.doc.line(last).from === range.to) last--;
    for (let n = first; n <= last; n++) lines.set(n, state.doc.line(n));
  }
  const all = [...lines.values()].sort((a, b) => a.number - b.number);
  // 複数行にまとめて付けるときは、段落の区切りの空行を項目にしない
  return all.length > 1 ? all.filter((line) => line.text.trim() !== "") : all;
}

/**
 * 選択範囲の各行に接頭辞（見出し・引用・箇条書き・番号・タスク）を付ける。
 * 全行に同じ記法が付いていれば外し、別の記法が付いていれば置き換える。字下げは保つ。
 * `"1. "` を渡すと連番付きの番号付きリストとして扱う。
 */
export const toggleLinePrefix =
  (prefix: string): StateCommand =>
  ({ state, dispatch }) => {
    const targets = selectedLines(state).map((line) => {
      const match = BLOCK_PREFIX.exec(line.text) as RegExpExecArray;
      const indent = match[1];
      const existing = match[2] ?? "";
      return { from: line.from + indent.length, existing };
    });
    const removing = targets.every(({ existing }) => existing && isSamePrefix(existing, prefix));
    const ordered = kindOf(prefix) === "ordered";

    const changes = state.changes(
      targets.map(({ from, existing }, index) => ({
        from,
        to: from + existing.length,
        insert: removing ? "" : ordered ? `${index + 1}. ` : prefix,
      })),
    );
    // 行頭のカーソルも接頭辞の後ろへ進め、そのまま書き始められるようにする
    dispatch(
      state.update({
        changes,
        selection: state.selection.map(changes, 1),
        scrollIntoView: true,
        userEvent: "input",
      }),
    );
    return true;
  };

/**
 * `open` と `close` の間に選択範囲を挟んだブロックを挿入する。
 * 行の途中なら前後を空行で区切り、Markdown のブロックとして成立させる。
 */
export const insertBlock =
  (open: string, close: string): StateCommand =>
  ({ state, dispatch }) => {
    const tr = state.changeByRange((range) => {
      const startLine = state.doc.lineAt(range.from);
      const endLine = state.doc.lineAt(range.to);
      const lead = range.from === startLine.from ? "" : "\n\n";
      const trail = range.to === endLine.to ? "" : "\n\n";
      const inner = state.sliceDoc(range.from, range.to);
      const start = range.from + lead.length + open.length;
      return {
        changes: {
          from: range.from,
          to: range.to,
          insert: `${lead}${open}${inner}${close}${trail}`,
        },
        range: EditorSelection.range(start, start + inner.length),
      };
    });
    dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input" }));
    return true;
  };

const LINK_TEXT_PLACEHOLDER = "リンクテキスト";
const LINK_URL_PLACEHOLDER = "https://";

/** 選択文字列をリンクにする。次に書き換える部分（テキストか URL）を選択状態にする。 */
export const insertLink: StateCommand = ({ state, dispatch }) => {
  const tr = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    const text = selected || LINK_TEXT_PLACEHOLDER;
    const insert = `[${text}](${LINK_URL_PLACEHOLDER})`;
    const urlStart = range.from + text.length + 3;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: selected
        ? EditorSelection.range(urlStart, urlStart + LINK_URL_PLACEHOLDER.length)
        : EditorSelection.range(range.from + 1, range.from + 1 + text.length),
    };
  });
  dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input" }));
  return true;
};

/**
 * 選択範囲をテキストで置き換える（スニペット・表用）。行の途中なら空行で区切る。
 * 選択文字列を残すとコードフェンスの後ろに繋がり、ブロックが閉じなくなるため置き換える。
 */
export const insertText =
  (text: string): StateCommand =>
  ({ state, dispatch }) => {
    const tr = state.changeByRange((range) => {
      const lead = range.from === state.doc.lineAt(range.from).from ? "" : "\n\n";
      const trail = range.to === state.doc.lineAt(range.to).to ? "" : "\n\n";
      const cursor = range.from + lead.length + text.length;
      return {
        changes: { from: range.from, to: range.to, insert: `${lead}${text}${trail}` },
        range: EditorSelection.cursor(cursor),
      };
    });
    dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input" }));
    return true;
  };
