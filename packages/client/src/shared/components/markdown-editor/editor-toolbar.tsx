import type { StateCommand } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";
import { ALLOWED_MIME_TYPES } from "@riskarm/shared";
import {
  Bold,
  Braces,
  Code,
  FileSymlink,
  Heading2,
  ImagePlus,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  Quote,
  SquareCode,
  Strikethrough,
  Table,
} from "lucide-react";
import type React from "react";
import { useId, useRef, useState } from "react";
import { insetFocusRingClass } from "../styles";
import { insertBlock, insertLink, insertText, toggleLinePrefix, wrapSelection } from "./commands";
import { FORMAT_SHORTCUTS, formatKey } from "./format-shortcuts";
import { SnippetMenu } from "./snippet-menu";

interface FormatAction {
  label: string;
  icon: LucideIcon;
  command: StateCommand;
  /** CodeMirror のキー表記 */
  key?: string;
}

const TABLE_TEMPLATE = "| 項目 | 内容 |\n| --- | --- |\n|  |  |";

const FORMAT_ACTIONS: FormatAction[][] = [
  [
    { ...FORMAT_SHORTCUTS.bold, icon: Bold, command: wrapSelection("**") },
    { ...FORMAT_SHORTCUTS.italic, icon: Italic, command: wrapSelection("*") },
    { ...FORMAT_SHORTCUTS.strikethrough, icon: Strikethrough, command: wrapSelection("~~") },
    { label: "見出し", icon: Heading2, command: toggleLinePrefix("## ") },
  ],
  [
    { label: "引用", icon: Quote, command: toggleLinePrefix("> ") },
    { label: "箇条書き", icon: List, command: toggleLinePrefix("- ") },
    { label: "番号付きリスト", icon: ListOrdered, command: toggleLinePrefix("1. ") },
    { label: "タスクリスト", icon: ListTodo, command: toggleLinePrefix("- [ ] ") },
    { label: "表", icon: Table, command: insertText(TABLE_TEMPLATE) },
  ],
  [
    { ...FORMAT_SHORTCUTS.inlineCode, icon: Code, command: wrapSelection("`") },
    { ...FORMAT_SHORTCUTS.codeBlock, icon: SquareCode, command: insertBlock("```\n", "\n```") },
    { ...FORMAT_SHORTCUTS.link, icon: Link, command: insertLink },
  ],
];

/** ツールバーと同じ操作をキーボードからも呼べるようにする */
export const FORMAT_KEYBINDINGS: KeyBinding[] = FORMAT_ACTIONS.flat().flatMap(({ key, command }) =>
  key ? [{ key, run: command }] : [],
);

// ボタンは 2px の間隔で並ぶので、フォーカスの枠を内側に描く
const buttonClass = `p-1.5 rounded-sm text-text-secondary hover:bg-surface-hover hover:text-text-primary cursor-pointer ${insetFocusRingClass} disabled:opacity-40 disabled:cursor-not-allowed`;

interface EditorToolbarProps {
  disabled: boolean;
  onCommand: (command: StateCommand) => void;
  onPickImages: (files: File[]) => void;
  /** 渡したときだけ「Findingへの参照を挿入」を出す（Finding の画面） */
  onInsertFindingRef?: () => void;
}

/**
 * 書式ボタン・画像・スニペットのツールバー。
 * Tab で止まるのは1か所だけにし、ボタン間は左右キーで移動する（WAI-ARIA toolbar パターン）。
 */
export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  disabled,
  onCommand,
  onPickImages,
  onInsertFindingRef,
}) => {
  const snippetMenuId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const buttons = () =>
    Array.from(toolbarRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    const list = buttons();
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    const next = {
      ArrowRight: (current + 1) % list.length,
      ArrowLeft: (current - 1 + list.length) % list.length,
      Home: 0,
      End: list.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActiveIndex(next);
    list[next]?.focus();
  };

  let index = 0;
  const rovingProps = () => {
    const own = index++;
    return {
      tabIndex: own === activeIndex ? 0 : -1,
      onFocus: () => setActiveIndex(own),
      disabled,
      // クリックでエディタの選択範囲を失わない
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
      className: buttonClass,
    };
  };

  return (
    <>
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="書式"
        onKeyDown={handleKeyDown}
        className="flex flex-wrap items-center gap-0.5"
      >
        {FORMAT_ACTIONS.map((group) => (
          <div
            key={group[0].label}
            className="flex items-center gap-0.5 pr-1 mr-1 border-r border-border"
          >
            {group.map(({ label, icon: Icon, command, key }) => {
              const title = key ? `${label} (${formatKey(key)})` : label;
              return (
                <button
                  key={label}
                  type="button"
                  aria-label={title}
                  title={title}
                  onClick={() => onCommand(command)}
                  {...rovingProps()}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        ))}
        {onInsertFindingRef && (
          <button
            type="button"
            aria-label="Findingへの参照を挿入（[[ に続けてタイトルを入力しても可）"
            title="Findingへの参照を挿入（[[ に続けてタイトルを入力しても可）"
            onClick={onInsertFindingRef}
            {...rovingProps()}
          >
            <FileSymlink className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          aria-label="画像を挿入（貼り付け・ドロップも可）"
          title="画像を挿入（貼り付け・ドロップも可）"
          onClick={() => fileInputRef.current?.click()}
          {...rovingProps()}
        >
          <ImagePlus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          popoverTarget={snippetMenuId}
          aria-label="スニペットを挿入"
          title="スニペットを挿入（HTTP リクエスト・PoC など）"
          {...rovingProps()}
        >
          <Braces className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <SnippetMenu id={snippetMenuId} onInsert={(text) => onCommand(insertText(text))} />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALLOWED_MIME_TYPES.join(",")}
        aria-label="画像を挿入"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          onPickImages(files);
        }}
      />
    </>
  );
};
