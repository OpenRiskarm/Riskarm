import type React from "react";
import { useId } from "react";
import { checkboxClass } from "./styles";

/** ids をまとめて選択に加える（select が false なら外す） */
export const setSelected = (
  selected: ReadonlySet<number>,
  ids: readonly number[],
  select: boolean,
): Set<number> => {
  const next = new Set(selected);
  for (const id of ids) {
    if (select) next.add(id);
    else next.delete(id);
  }
  return next;
};

interface TriStateCheckboxProps
  extends Omit<React.ComponentProps<"input">, "type" | "checked" | "onChange" | "onToggle"> {
  /** 対象のうち選んでいる数。一部だけなら indeterminate にする */
  selectedCount: number;
  total: number;
  /** select が true ならすべて選び、false ならすべて外す（すべて選んでいるときに押すと false） */
  onSelectAll: (select: boolean) => void;
  /** 右に置くラベル。省略したときは aria-label で名前を付ける */
  label?: React.ReactNode;
}

/** まとめて選ぶチェックボックス。全部・一部・なしの 3 状態を示す */
export const TriStateCheckbox: React.FC<TriStateCheckboxProps> = ({
  selectedCount,
  total,
  onSelectAll,
  label,
  className = "",
  id,
  ...props
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const input = (
    <input
      id={inputId}
      type="checkbox"
      className={`${checkboxClass} ${className}`}
      checked={total > 0 && selectedCount === total}
      ref={(element) => {
        if (element) element.indeterminate = selectedCount > 0 && selectedCount < total;
      }}
      disabled={total === 0}
      onChange={() => onSelectAll(selectedCount < total)}
      {...props}
    />
  );
  if (label === undefined) return input;
  return (
    <label htmlFor={inputId} className="flex cursor-pointer items-center gap-2 text-text-primary">
      {input}
      {label}
    </label>
  );
};
