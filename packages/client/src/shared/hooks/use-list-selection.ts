import type { RowSelectionState } from "@tanstack/react-table";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { isModalOpen, isTextEntryTarget } from "../components/keyboard-shortcuts";

const NO_ROWS: RowSelectionState = {};

interface ListSelectionOptions<T> {
  /** 一覧の条件（ドメイン・ページ・ソート・検索）。変わると選択を空にする */
  key: string;
  /** 今のページの行 */
  items: readonly T[];
  getId: (item: T) => number;
  /** 選べない行はその理由を返す（DataTable の getRowSelectBlockedReason と同じもの）。省略するとすべて選べる */
  getSelectBlockedReason?: (item: T) => string | undefined;
  /** パネルが開いている間の Esc はパネルを閉じるためのものなので、選択を解除しない */
  panelOpen: boolean;
  /** Esc で解除したことを読み上げる */
  announce: (text: string) => void;
}

/**
 * 一覧の行の選択（一括操作用）。選択は今の一覧の条件に対して持ち、条件が変われば空にする。
 * 選択中は Esc で解除する（入力欄・メニュー・モーダル・パネルの Esc は除く）
 *
 * @example
 * const selection = useListSelection({ key: JSON.stringify(params), items, getId: (f) => f.id, panelOpen, announce });
 * <DataTable rowSelection={selection.rowSelection} onRowSelectionChange={selection.setRowSelection} />
 */
export function useListSelection<T>({
  key,
  items,
  getId,
  getSelectBlockedReason,
  panelOpen,
  announce,
}: ListSelectionOptions<T>) {
  const [selection, setSelection] = useState<{ key: string; rows: RowSelectionState }>({
    key,
    rows: {},
  });
  const currentRows = selection.key === key ? selection.rows : NO_ROWS;
  // 取り直しで選べなくなった行（担当者が変わったなど）は選択から外す。
  // 状態からも外し、後で選べるようになったときにユーザーの知らないまま選んだ状態へ戻さない
  const blockedIds = getSelectBlockedReason
    ? items
        .filter((item) => currentRows[getId(item)] && getSelectBlockedReason(item) !== undefined)
        .map(getId)
    : [];
  const rowSelection =
    blockedIds.length === 0
      ? currentRows
      : Object.fromEntries(
          Object.entries(currentRows).filter(([id]) => !blockedIds.includes(Number(id))),
        );
  const setRowSelection = (rows: RowSelectionState) => setSelection({ key, rows });
  // 描画中の更新は React がこの描画を捨ててすぐ描き直す。描き直しでは blockedIds が空になるので繰り返さない
  if (blockedIds.length > 0) setRowSelection(rowSelection);
  // 同じ条件の取り直しで一覧から外れた行は、選択に残っていても数えず送らない
  const selectedItems = items.filter((item) => rowSelection[getId(item)]);

  const clearSelection = () => setRowSelection({});

  // 一括操作の応答の後に、押したときから一覧や選択が変わったかを最新の描画と比べる
  const latest = useRef({ selection, key, clearSelection });
  useLayoutEffect(() => {
    latest.current = { selection, key, clearSelection };
  });
  /** 押したときの選択（この描画のもの）から、応答を待つ間に一覧も選択も変わっていなければ解除する */
  const clearSelectionIfUnchanged = () => {
    const now = latest.current;
    if (now.key === key && now.selection === selection) now.clearSelection();
  };

  const hasSelection = selectedItems.length > 0;
  const onSelectionKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    // メニューの Esc は Radix が既定の動作を止めるので、上の defaultPrevented で除く
    if (panelOpen || isModalOpen()) return;
    if (isTextEntryTarget(event.target)) return;
    event.preventDefault();
    clearSelection();
    announce("選択を解除しました");
  });
  useEffect(() => {
    if (!hasSelection) return;
    const listener = (event: KeyboardEvent) => onSelectionKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [hasSelection]);

  return {
    rowSelection,
    setRowSelection,
    selectedItems,
    clearSelection,
    clearSelectionIfUnchanged,
  };
}
