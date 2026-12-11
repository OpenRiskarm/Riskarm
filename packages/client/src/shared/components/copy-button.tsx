import type React from "react";
import { ActionIcons } from "./action-icons";
import { IconButton } from "./button";
import { toast } from "./toast";

/**
 * 値をクリップボードにコピーする。label は「トークンをコピー」のように対象を含める。
 * 入力欄の横では欄と同じ高さの枠付きのボタン、表のセル（inCell）では行の中の「…」と同じ枠の無い小さなボタンにする
 */
export const CopyButton: React.FC<{ value: string; label: string; inCell?: boolean }> = ({
  value,
  label,
  inCell = false,
}) => (
  <IconButton
    icon={ActionIcons.copy}
    label={label}
    {...(inCell ? {} : { variant: "secondary", outline: true })}
    onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        toast.success("コピーしました");
      } catch (error) {
        console.error("[clipboard] コピーに失敗しました:", error);
        toast.error("コピーできませんでした。値を選択して手動でコピーしてください");
      }
    }}
  />
);
