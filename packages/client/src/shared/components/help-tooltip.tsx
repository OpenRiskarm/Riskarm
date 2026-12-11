import { CircleHelp } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { focusRingClass } from "./styles";
import { Tooltip } from "./tooltip";

interface HelpTooltipProps {
  /** ボタンのアクセシブルネーム（何についての説明か） */
  label: string;
  children: React.ReactNode;
}

/** 入力欄のラベルの横の ? から出す補足 */
export interface FieldHelp {
  label: string;
  content: React.ReactNode;
}

/** 画面に説明文を置かず、? のホバー・フォーカス・クリックで説明を出す */
export const HelpTooltip: React.FC<HelpTooltipProps> = ({ label, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip content={children} open={open} onOpenChange={setOpen} side="right">
      <button
        type="button"
        aria-label={label}
        className={`inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-text-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-text-primary ${focusRingClass} disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent`}
        // Radix のツールチップは pointerdown と click で閉じる。ホバーやフォーカスで開いた説明を押して消さないよう、
        // 押したときは開くだけにする（閉じるのは Esc、外側のクリック、ポインタやフォーカスが離れたとき）
        onPointerDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.preventDefault();
          setOpen(true);
        }}
      >
        <CircleHelp className="size-4" aria-hidden="true" />
      </button>
    </Tooltip>
  );
};
