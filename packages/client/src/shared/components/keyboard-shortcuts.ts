import { FORMAT_SHORTCUTS, formatKey } from "./markdown-editor/format-shortcuts";

/** キーボード操作の一覧とヒント行に出す1行 */
export interface ShortcutHelpItem {
  keys: string;
  label: string;
}

/**
 * 文字や値を入れる欄（文字の入力欄・contenteditable・select）の中か。
 * これらの中のキーは欄の操作（文字の入力、取り消しなど）に使うので、画面のキー操作に使わない
 */
export const isTextEntryTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.closest(
      "input:not([type='checkbox'], [type='radio']), textarea, select, [contenteditable='true']",
    ) !== null);

/** モーダルを開いているか。モーダルのキーはモーダル自身のためのもの */
export const isModalOpen = (): boolean => document.querySelector("dialog[open]") !== null;

/** パネルで前後の項目へ移るキー。KeyboardEvent.code の `Key` の後ろと同じ文字 */
export const PANEL_KEYS = { next: "J", previous: "K" } as const;

/** 通知へフォーカスを移すキー（sonner の Toaster の hotkey。KeyboardEvent の修飾キーと code） */
const TOAST_HOTKEY_LETTER = "t";
export const TOAST_HOTKEY = ["altKey", `Key${TOAST_HOTKEY_LETTER.toUpperCase()}`];

/** キーボード操作の一覧の「全体」に出すキー */
export const GLOBAL_SHORTCUT_GROUPS: { title: string; items: ShortcutHelpItem[] }[] = [
  {
    title: "パネルを開いているとき",
    items: [{ keys: "Esc", label: "パネルを閉じる" }],
  },
  {
    title: "通知",
    items: [{ keys: formatKey(`Alt-${TOAST_HOTKEY_LETTER}`), label: "通知へ移る" }],
  },
  {
    title: "Markdown の入力欄",
    items: Object.values(FORMAT_SHORTCUTS).map(({ label, key }) => ({
      keys: formatKey(key),
      label,
    })),
  },
];
