import type { LucideIcon } from "lucide-react";
import type React from "react";

interface StatusLabelProps {
  label: string;
  /** 文字の色（text-*）。アイコンも同じ色で描く */
  tone: string;
  /**
   * 色の付いた目印。診断項目の進捗や結果はアイコンにし、色を見分けにくくても形で区別できるようにする。
   * 危険度と Finding の進捗は点（bg-* の色）にする
   */
  mark: LucideIcon | { dot: string };
  className?: string;
}

/**
 * 状態や段階の値を、色の付いた目印と文字で示す。同じ種類の値はどの画面でもこの部品で描く。
 * 表の列見出しや「危険度:」の見出しと並べて使うので、読み上げ用の前置きは付けない。
 * 文字の大きさは置かれた場所（表のセル、見出しなど）から継承する
 */
export const StatusLabel: React.FC<StatusLabelProps> = ({
  label,
  tone,
  mark: Mark,
  className = "",
}) => (
  <span
    className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${tone} ${className}`}
  >
    {"dot" in Mark ? (
      <span className={`size-2 shrink-0 rounded-full ${Mark.dot}`} aria-hidden="true" />
    ) : (
      <Mark className="size-4 shrink-0" aria-hidden="true" />
    )}
    {label}
  </span>
);
