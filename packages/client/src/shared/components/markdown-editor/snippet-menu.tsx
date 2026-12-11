import type React from "react";
import { useEffect, useRef } from "react";
import { insetFocusRingClass, popoverPanelClass } from "../styles";
import { hidePopoverUntilPlaced, placePopoverBelowTrigger } from "./popover-position";
import { SNIPPETS } from "./snippets";

interface SnippetMenuProps {
  /** 起動ボタンの `popoverTarget` に渡す id */
  id: string;
  onInsert: (text: string) => void;
}

/**
 * 定型ブロックの挿入メニュー。キーボードで開くと先頭項目にフォーカスし、上下キーで選べる。
 * ポインターで開いたときはメニュー自身にフォーカスし、ポインターを重ねた項目だけをハイライトする
 */
export const SnippetMenu: React.FC<SnippetMenuProps> = ({ id, onInsert }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  // 直前の操作がポインターか。開いたときにどこへフォーカスするかを決める
  const lastInputIsPointer = useRef(false);
  useEffect(() => {
    const onPointer = () => {
      lastInputIsPointer.current = true;
    };
    const onKey = () => {
      lastInputIsPointer.current = false;
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);
  const items = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);

  const moveFocus = (event: React.KeyboardEvent) => {
    // Tab でメニューの外へ出たら閉じる（開いたまま内容に被さらないように）
    if (event.key === "Tab") {
      menuRef.current?.hidePopover();
      return;
    }
    const list = items();
    // メニュー自身にフォーカスがあるとき（ポインターで開いた直後など）は -1
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    const onMenu = current < 0;
    const next = {
      ArrowDown: (current + 1) % list.length,
      ArrowUp: onMenu ? list.length - 1 : (current - 1 + list.length) % list.length,
      Home: 0,
      End: list.length - 1,
      // メニュー自身では Space / Enter で先頭の項目へ移る（ページをスクロールさせない）
      ...(onMenu && { " ": 0, Enter: 0 }),
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    list[next]?.focus();
  };

  return (
    <div
      ref={menuRef}
      id={id}
      popover="auto"
      role="menu"
      aria-label="スニペット"
      onBeforeToggle={hidePopoverUntilPlaced}
      onToggle={(event) => {
        placePopoverBelowTrigger(event);
        if (event.newState !== "open") return;
        if (lastInputIsPointer.current) menuRef.current?.focus();
        else items()[0]?.focus();
      }}
      // ポインターが外へ出たらハイライトを外す（フォーカスをメニュー自身へ戻す）
      onPointerLeave={() => {
        if (
          menuRef.current?.contains(document.activeElement) &&
          document.activeElement !== menuRef.current
        )
          menuRef.current.focus();
      }}
      onKeyDown={moveFocus}
      tabIndex={-1}
      className={`${popoverPanelClass} min-w-48 py-1 text-sm outline-hidden`}
    >
      {SNIPPETS.map((snippet) => (
        <button
          key={snippet.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          // ポインターを重ねた項目へフォーカスを移し、ハイライト（フォーカスのある項目）を常に 1 つにする。
          // スクリプトで移したフォーカスが :focus-visible になるかは直前の操作で変わるので、帯と背景は :focus で付ける
          onPointerMove={(event) => event.currentTarget.focus()}
          onClick={() => {
            menuRef.current?.hidePopover();
            onInsert(snippet.text);
          }}
          data-no-hover-bar
          className={`selection-bar-start block w-full px-3 py-1.5 text-left text-text-primary cursor-pointer focus:selection-bar-on focus:bg-surface-hover ${insetFocusRingClass}`}
        >
          {snippet.label}
        </button>
      ))}
    </div>
  );
};
