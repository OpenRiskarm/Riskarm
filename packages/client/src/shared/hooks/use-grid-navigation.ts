import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { isTextEntryTarget, type ShortcutHelpItem } from "../components/keyboard-shortcuts";

export interface GridPosition {
  row: number;
  col: number;
}

export interface GridShortcut {
  /** KeyboardEvent.code。key と違い、Shift を押してもキーボードの配列でも変わらない */
  code: string;
  shift?: boolean;
  /** 一覧に出すキーの表記 */
  keys: string;
  label: string;
  run: (position: GridPosition) => void;
}

const MOVE_HELP_ITEM: ShortcutHelpItem = { keys: "← ↑ → ↓", label: "セルを移動" };

/**
 * 数字キーと Shift+数字キーで選ぶ2種類の値の要約。useGridNavigation の hintShortcuts に渡す
 *
 * @example
 * digitShortcutHints({ label: "結果", count: 4 }, { label: "進捗", count: 5 })
 * // → [{ keys: "1–4", label: "結果" }, { keys: "Shift+1–5", label: "進捗" }]
 */
export const digitShortcutHints = (
  digit: { label: string; count: number },
  shiftDigit: { label: string; count: number },
): ShortcutHelpItem[] => [
  { keys: `1–${digit.count}`, label: digit.label },
  { keys: `Shift+1–${shiftDigit.count}`, label: shiftDigit.label },
];

interface GridNavigationOptions {
  /**
   * 行と列の id（表示の順）。条件の変更で行や列の並びが変わっても、同じ id の行と列のセルにフォーカスを保つ。
   * id から位置を引く表を配列が変わったときだけ作るので、描画のたびに作り直さない（useMemo）
   */
  rowKeys: readonly GridKey[];
  colKeys: readonly GridKey[];
  /** Enter で行う操作（パネルを開くなど）の名前 */
  activateLabel: string;
  onActivate: (position: GridPosition) => void;
  shortcuts?: readonly GridShortcut[];
  /** shortcuts の要約。ヒント行に出す（digitShortcutHints で作る） */
  hintShortcuts?: readonly ShortcutHelpItem[];
  /**
   * フォーカスしていたセルが消えたとき。moved は隣のセルへ移した、
   * emptied はグリッドが空になってフォーカスを移す先が無い（呼び出し側が移す）
   */
  onFocusLost?: (reason: "moved" | "emptied") => void;
}

type GridKey = string | number;

/**
 * 表のキー操作のヒント（featured）と全キーの一覧（shortcuts）。ShortcutHint に渡す。
 * 同じ操作の表を並べて1つのヒントを出すときは、useGridNavigation の代わりにこれで作る
 */
export function gridHelpItems({
  activateLabel,
  shortcuts = [],
  hintShortcuts = [],
}: Pick<GridNavigationOptions, "activateLabel" | "shortcuts" | "hintShortcuts">): {
  featured: ShortcutHelpItem[];
  shortcuts: ShortcutHelpItem[];
} {
  return {
    featured: [MOVE_HELP_ITEM, { keys: "Enter", label: activateLabel }, ...hintShortcuts],
    shortcuts: [
      MOVE_HELP_ITEM,
      { keys: "Home / End", label: "行の先頭 / 末尾へ移動" },
      { keys: "Ctrl+Home / Ctrl+End", label: "表の先頭 / 末尾へ移動" },
      { keys: "Enter", label: activateLabel },
      ...shortcuts.map(({ keys, label }) => ({ keys, label })),
    ],
  };
}

/** Tab で入るセル。id が残っていれば、並びが変わってもその行と列を指す */
interface ActiveCell extends GridPosition {
  rowKey?: GridKey;
  colKey?: GridKey;
}

const CELL_ATTRIBUTE = "data-grid-cell";

/**
 * セルに付ける属性。useGridNavigation の getCellProps と同じもの。
 * 行を memo にした表で、Tab で入るセルかどうかだけを行に渡して使う
 */
export const gridCellProps = (row: number, col: number, tabbable: boolean) => ({
  [CELL_ATTRIBUTE]: `${row}:${col}`,
  tabIndex: tabbable ? 0 : -1,
});

/**
 * セルの中の入力欄やボタンでのキー操作は、その部品に任せる
 * （文字の入力、カーソル移動、Enter でのボタンの実行など）。
 */
export function isInsideControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || target.hasAttribute(CELL_ATTRIBUTE)) return false;
  return (
    isTextEntryTarget(target) || target.closest("input, button, a[href], [role='button']") !== null
  );
}

function positionOf(target: EventTarget | null): GridPosition | null {
  const cell = target instanceof Element ? target.closest(`[${CELL_ATTRIBUTE}]`) : null;
  const [row, col] = (cell?.getAttribute(CELL_ATTRIBUTE) ?? "").split(":").map(Number);
  return row === undefined || col === undefined || Number.isNaN(row) || Number.isNaN(col)
    ? null
    : { row, col };
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max - 1));

const indexOfKeys = (keys: readonly GridKey[]) => new Map(keys.map((key, index) => [key, index]));

/**
 * 表のセルを矢印キーで移動する（roving tabindex）。Tab で表に入ると最後にいたセルへ戻る。
 * Enter で onActivate、shortcuts で値の設定などを行う。キー操作は hintItems と helpItems を ShortcutHint に渡して示す。
 * セルの中の入力欄にフォーカスがあるときは何もしない。
 * フォーカスの移動は table の 1 つの onFocus で受け、Tab で入るセルが変わったときだけ描き直す。
 *
 * @example
 * const grid = useGridNavigation({ rowKeys, colKeys, activateLabel: "開く", onActivate });
 * <table {...grid.gridProps}>… <td {...grid.getCellProps(row, col)}>…</td> …</table>
 * <ShortcutHint featured={grid.hintItems} shortcuts={grid.helpItems} />
 */
export function useGridNavigation({
  rowKeys,
  colKeys,
  activateLabel,
  onActivate,
  shortcuts = [],
  hintShortcuts = [],
  onFocusLost,
}: GridNavigationOptions) {
  const containerRef = useRef<HTMLTableElement>(null);
  // セルにフォーカスがあったか。値の変更で条件から外れてセルが消えたときに戻すため
  const focusInside = useRef(false);
  const [active, setActive] = useState<ActiveCell>({ row: 0, col: 0 });
  const rowCount = rowKeys.length;
  const colCount = colKeys.length;
  const rowIndex = useMemo(() => indexOfKeys(rowKeys), [rowKeys]);
  const colIndex = useMemo(() => indexOfKeys(colKeys), [colKeys]);

  // 最後にいたセルの今の位置。行か列が消えていれば、その向きは元の位置に近いセル（グリッドが小さくなっても1つは残す）
  const foundRow = active.rowKey === undefined ? undefined : rowIndex.get(active.rowKey);
  const foundCol = active.colKey === undefined ? undefined : colIndex.get(active.colKey);
  const located = foundRow !== undefined && foundCol !== undefined;
  const current: GridPosition = {
    row: foundRow ?? clamp(active.row, rowCount),
    col: foundCol ?? clamp(active.col, colCount),
  };
  // 並びが変わったら、記録した位置を今の位置に合わせる。後でそのセルが消えたときに、今の位置の近くへ移すため
  // （フォーカスのあるセルが DOM の中で動かないと focus は起きないので、描画の中で合わせる）
  if (located && (active.row !== foundRow || active.col !== foundCol)) {
    setActive({ ...active, row: foundRow, col: foundCol });
  }

  const focusCell = ({ row, col }: GridPosition) => {
    const target = { row: clamp(row, rowCount), col: clamp(col, colCount) };
    containerRef.current
      ?.querySelector<HTMLElement>(`[${CELL_ATTRIBUTE}="${target.row}:${target.col}"]`)
      ?.focus();
  };

  // フォーカスしていたセルが消える（行や列ごと隠れる）と body に移るので、同じセルか隣へ戻す。
  // 行と列の id を変えずにセルを消す表もある（DataTable は取得のエラーの間、行をエラーの表示に置き換える）ので、
  // 描画のたびに確かめる。フォーカスが body に無ければ何もしないので、毎回でも負荷はほとんど無い
  useEffect(() => {
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!focusInside.current || !lost) return;
    if (rowCount === 0 || colCount === 0) {
      focusInside.current = false;
      onFocusLost?.("emptied");
      return;
    }
    focusCell(current);
    // セルがまだ描かれていなければ（取得のエラーの表示の間など）、戻せた描画で知らせる
    if (!located && containerRef.current?.contains(document.activeElement)) {
      onFocusLost?.("moved");
    }
  });

  // セルが消えて body に移った後は表の blur が起きないので、ユーザーが表の外へフォーカスを移したら戻さない。
  // フォーカスの移らない所を押したときは focusin も起きないので、表の外の押下でも戻さない。
  // ただしフォーカスがセルに残る押下（スクロールバーやタッチのスクロール）では戻せるままにする
  useEffect(() => {
    const outside = (node: unknown) => !containerRef.current?.contains(node as Node);
    const onFocusIn = (event: FocusEvent) => {
      if (outside(event.target)) focusInside.current = false;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (outside(event.target) && outside(document.activeElement)) focusInside.current = false;
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, []);

  const onFocus = (event: React.FocusEvent) => {
    const position = positionOf(event.target);
    if (!position) return;
    focusInside.current = true;
    // 同じセルに戻っただけなら描き直さない（パネルを閉じてセルへ戻ったときなど）
    if (located && position.row === current.row && position.col === current.col) return;
    setActive({ ...position, rowKey: rowKeys[position.row], colKey: colKeys[position.col] });
  };

  const onBlur = (event: React.FocusEvent) => {
    const related = event.relatedTarget;
    if (related !== null) {
      if (!containerRef.current?.contains(related)) focusInside.current = false;
      return;
    }
    // 移り先が無い blur は、セルが消えたときと、グリッドの外の何も無い所を押したときに起こる。
    // セルが消えたときだけ戻せるよう、その後もセルが残っていれば外へ出たとみなす
    const cell = event.target;
    setTimeout(() => {
      if (cell.isConnected) focusInside.current = false;
    });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented || isInsideControl(event.target)) return;
    const position = positionOf(event.target);
    if (!position) return;
    if (event.altKey || event.metaKey) return;

    const { row, col } = position;
    const moves: Record<string, GridPosition> = {
      ArrowUp: { row: row - 1, col },
      ArrowDown: { row: row + 1, col },
      ArrowLeft: { row, col: col - 1 },
      ArrowRight: { row, col: col + 1 },
      Home: event.ctrlKey ? { row: 0, col: 0 } : { row, col: 0 },
      End: event.ctrlKey ? { row: rowCount - 1, col: colCount - 1 } : { row, col: colCount - 1 },
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      focusCell(move);
      return;
    }
    if (event.ctrlKey) return;
    if (event.key === "Enter") {
      event.preventDefault();
      onActivate(position);
      return;
    }
    // テンキーの数字も同じキーとして扱う。Shift を押したテンキーは End などのキーになるので変えない
    const code = /^\d$/.test(event.key)
      ? event.code.replace(/^Numpad(\d)$/, "Digit$1")
      : event.code;
    const shortcut = shortcuts.find(
      (candidate) => candidate.code === code && Boolean(candidate.shift) === event.shiftKey,
    );
    if (shortcut) {
      event.preventDefault();
      shortcut.run(position);
    }
  };

  const getCellProps = (row: number, col: number) =>
    gridCellProps(row, col, row === current.row && col === current.col);

  const { featured: hintItems, shortcuts: helpItems } = gridHelpItems({
    activateLabel,
    shortcuts,
    hintShortcuts,
  });

  return {
    gridProps: { ref: containerRef, onKeyDown, onFocus, onBlur },
    getCellProps,
    /** Tab で入るセルの位置。行を memo にした表では、これで行ごとの gridCellProps を決める */
    activeCell: current,
    /**
     * Tab で入るセルへフォーカスを移す（表の外の操作の後に表へ戻すとき）。
     * 同じ操作で行が動いても見えるよう、描画の後にそのセルまでスクロールする
     */
    focusActiveCell: () => {
      focusCell(current);
      requestAnimationFrame(() => {
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && containerRef.current?.contains(focused)) {
          focused.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        }
      });
    },
    /** ヒント行に常に出す、よく使うキー */
    hintItems,
    /** 全キーの一覧 */
    helpItems,
  };
}
