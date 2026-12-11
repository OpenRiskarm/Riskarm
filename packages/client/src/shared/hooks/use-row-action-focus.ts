import { useCallback, useEffect, useRef } from "react";
import { animateChildren } from "../utils/animate-children";

export type RowAction = "up" | "down" | "remove";

/** 戻す先のボタンが押せなくなっていたときの代わり（先頭へ上げたら「下へ」など） */
const FOCUS_FALLBACK: Record<RowAction, RowAction> = { up: "down", down: "up", remove: "up" };

/**
 * 並べ替え・削除できる行の一覧で、操作後にキーボードの位置を保つ。
 * ボタンが移動・消滅しても、同じ行の同じ操作（押せなければ代わりの操作、行が無ければ追加ボタン）へ戻す。
 * 一覧の ol には listRef を渡す。行が増え、消え、動いた位置が分かるよう auto-animate を付ける。
 *
 * @param fields useFieldArray の fields。並びが変わって描画し直した直後に戻す
 */
export function useRowActionFocus(fields: readonly { id: string }[]) {
  const listElement = useRef<HTMLOListElement | null>(null);
  const listRef = useCallback((element: HTMLOListElement | null) => {
    listElement.current = element;
    const stopAnimating = animateChildren(element);
    return () => {
      listElement.current = null;
      stopAnimating?.();
    };
  }, []);
  const addButtonRef = useRef<HTMLDivElement>(null);
  const pending = useRef<{ rowId: string; action: RowAction } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 並びが変わって描画し直した直後に実行したい
  useEffect(() => {
    const request = pending.current;
    if (!request || !listElement.current) return;
    pending.current = null;
    const find = (action: RowAction) =>
      listElement.current?.querySelector<HTMLButtonElement>(
        `[data-row-id="${CSS.escape(request.rowId)}"][data-row-action="${action}"]`,
      );
    const target = [find(request.action), find(FOCUS_FALLBACK[request.action])].find(
      (button) => button && !button.disabled,
    );
    (target ?? addButtonRef.current?.querySelector("button"))?.focus();
  }, [fields]);

  return {
    listRef,
    addButtonRef,
    /** 次の描画の後に、rowId の行の action ボタンへフォーカスを戻す。行が残らないなら undefined（追加ボタンへ） */
    focusAfterChange: (rowId: string | undefined, action: RowAction) => {
      pending.current = { rowId: rowId ?? "", action };
    },
    rowButtonProps: (rowId: string, action: RowAction) => ({
      "data-row-id": rowId,
      "data-row-action": action,
    }),
  };
}
