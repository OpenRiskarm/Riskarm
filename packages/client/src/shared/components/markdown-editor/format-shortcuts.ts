/**
 * 書式のキー（CodeMirror の表記）。ツールバーとキーボード操作の一覧で共有する。
 * エディタは遅延読み込みなので、このファイルは CodeMirror を読み込まない
 */
export const FORMAT_SHORTCUTS = {
  bold: { label: "太字", key: "Mod-b" },
  italic: { label: "斜体", key: "Mod-i" },
  strikethrough: { label: "取消線", key: "Mod-Shift-x" },
  inlineCode: { label: "インラインコード", key: "Mod-e" },
  // Ctrl+Shift+C は Chrome の DevTools（要素の検証）と衝突する
  codeBlock: { label: "コードブロック", key: "Mod-Alt-c" },
  link: { label: "リンク", key: "Mod-k" },
} as const;

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MODIFIER_LABELS: Record<string, string> = IS_MAC
  ? { Mod: "⌘", Shift: "⇧", Alt: "⌥" }
  : { Mod: "Ctrl", Shift: "Shift", Alt: "Alt" };

/** CodeMirror のキー表記を、ユーザーの OS に合わせた表記にする */
export function formatKey(key: string): string {
  return key
    .split("-")
    .map((part) => MODIFIER_LABELS[part] ?? part.toUpperCase())
    .join(IS_MAC ? "" : "+");
}
