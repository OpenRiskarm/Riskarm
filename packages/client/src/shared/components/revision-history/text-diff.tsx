import { Chunk, MergeView } from "@codemirror/merge";
import { EditorState, Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type React from "react";
import { useEffect, useMemo, useRef } from "react";

// 色はトークンで付け、色だけに頼らないよう行頭の記号と、変わった文字の取り消し線・下線でも示す。
// @codemirror/merge の基本のテーマはライト・ダークの指定（&light など）で詳細度が高いので、.cm-editor を重ねて上回る
const diffTheme = EditorView.theme({
  "&": { fontSize: "0.875rem", backgroundColor: "transparent", color: "var(--color-text-primary)" },
  ".cm-content": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    padding: "4px 0",
  },
  ".cm-line": { padding: "0 8px" },
  ".cm-gutters": { backgroundColor: "transparent", border: "none" },
  "&.cm-editor.cm-merge-a .cm-changedLine": { backgroundColor: "var(--color-diff-deleted)" },
  "&.cm-editor.cm-merge-b .cm-changedLine": { backgroundColor: "var(--color-diff-inserted)" },
  "&.cm-editor.cm-merge-a .cm-changedText": {
    background: "var(--color-diff-deleted-strong)",
    textDecoration: "line-through",
  },
  "&.cm-editor.cm-merge-b .cm-changedText": {
    background: "var(--color-diff-inserted-strong)",
    textDecoration: "underline",
  },
  "&.cm-editor .cm-changeGutter": { width: "1.25em", paddingLeft: "0", textAlign: "center" },
  "&.cm-editor.cm-merge-a .cm-changedLineGutter": {
    background: "var(--color-diff-deleted)",
    color: "var(--color-danger-text)",
  },
  "&.cm-editor.cm-merge-b .cm-changedLineGutter": {
    background: "var(--color-diff-inserted)",
    color: "var(--color-success-text)",
  },
  "&.cm-merge-a .cm-changedLineGutter::before": { content: '"−"' },
  "&.cm-merge-b .cm-changedLineGutter::before": { content: '"+"' },
  "&.cm-editor .cm-collapsedLines": {
    color: "var(--color-text-secondary)",
    background: "var(--color-surface-sunken)",
    fontFamily: "inherit",
    fontSize: "0.75rem",
  },
});

const PHRASES = EditorState.phrases.of({ "$ unchanged lines": "変更のない $ 行" });

interface TextDiffProps {
  before: string;
  after: string;
  /** 読み上げの名前。左右に「（変更前）」「（変更後）」を付ける */
  label: string;
  /** 変更のない行を折りたたむ */
  collapseUnchanged: boolean;
}

const readable = (text: string) => text.replaceAll("\n", "（改行）");

// MergeView の既定と同じ。読み上げの変更箇所も同じ設定で求め、画面の強調と合わせる
const DIFF_CONFIG = { scanLimit: 500 };
// CodeMirror の文書と同じく、CRLF と CR も改行として行に分ける
const lines = (text: string) => Text.of(text.split(/\r\n?|\n/));

/**
 * 変わった箇所ごとの読み上げの文。画面の色と取り消し線・下線の代わりに、変わった文字とその行を伝える。
 * 行の番号は、削除だけなら変更前、それ以外は変更後の文章のもの
 */
export function changedParts(before: string, after: string) {
  const a = lines(before);
  const b = lines(after);
  return Chunk.build(a, b, DIFF_CONFIG).flatMap((chunk) =>
    chunk.changes.map((change) => {
      let fromA = chunk.fromA + change.fromA;
      let fromB = chunk.fromB + change.fromB;
      const toA = chunk.fromA + change.toA;
      const toB = chunk.fromB + change.toB;
      // 行の追加・削除は前の行の末尾の改行から始まるので、その改行を除いて追加・削除した行から数える
      if (fromA === toA && toB - fromB > 1 && b.sliceString(fromB, fromB + 1) === "\n") fromB++;
      if (fromB === toB && toA - fromA > 1 && a.sliceString(fromA, fromA + 1) === "\n") fromA++;
      const removed = readable(a.sliceString(fromA, toA));
      const added = readable(b.sliceString(fromB, toB));
      const key = `${fromA}-${fromB}`;
      if (!added) {
        return { key, text: `変更前の ${a.lineAt(fromA).number} 行目: 「${removed}」を削除` };
      }
      const line = `変更後の ${b.lineAt(fromB).number} 行目`;
      return {
        key,
        text: removed
          ? `${line}: 「${removed}」を「${added}」に変更`
          : `${line}: 「${added}」を追加`,
      };
    }),
  );
}

/** 2 つの文章を左右に並べ、変わった行と文字を示す。読み取り専用 */
export const TextDiff: React.FC<TextDiffProps> = ({ before, after, label, collapseUnchanged }) => {
  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = parentRef.current;
    if (!parent) return;
    const side = (doc: string, name: string) => ({
      doc,
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": `${label}（${name}）` }),
        PHRASES,
        diffTheme,
      ],
    });
    const view = new MergeView({
      a: side(before, "変更前"),
      b: side(after, "変更後"),
      parent,
      gutter: true,
      highlightChanges: true,
      diffConfig: DIFF_CONFIG,
      collapseUnchanged: collapseUnchanged ? { margin: 2, minSize: 4 } : undefined,
    });
    return () => view.destroy();
  }, [before, after, label, collapseUnchanged]);

  const parts = useMemo(() => changedParts(before, after), [before, after]);

  return (
    <>
      {parts.length > 0 && (
        <ul aria-label={`${label}の変更箇所`} className="sr-only">
          {parts.map((part) => (
            <li key={part.key}>{part.text}</li>
          ))}
        </ul>
      )}
      <div ref={parentRef} className="border border-border" />
    </>
  );
};
