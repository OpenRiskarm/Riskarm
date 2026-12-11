import { Ellipsis, type LucideIcon } from "lucide-react";
import type React from "react";
import { IconButton } from "./button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "./menu";

export type RowAction = {
  label: string;
  icon: LucideIcon;
  /** 削除など破壊的な操作 */
  danger?: boolean;
  disabled?: boolean;
  /** 実行中。メニューのボタンにスピナーを出し、終わるまで開かせない */
  pending?: boolean;
} & (
  | { onSelect: () => void; to?: undefined }
  /** 別の画面への移動。リンクにするので、新しいタブでも開ける */
  | { to: string; onSelect?: undefined }
);

/**
 * 一覧の行末やページの見出しの右端に置く「…」メニュー。削除や使う頻度の低い操作を入れる。
 *
 * @example
 * <RowActionsMenu items={[{ label: "削除", icon: ActionIcons.delete, danger: true, onSelect: remove }]} />
 */
export const RowActionsMenu: React.FC<{
  items: readonly RowAction[];
  /** ボタンのアクセシブルネーム。行ごとに区別するときは対象の名前を含める */
  label?: string;
  /** 閉じた後のフォーカスの移動。MenuContent の onCloseAutoFocus を参照 */
  onCloseAutoFocus?: (event: Event) => void;
}> = ({ items, label = "その他の操作", onCloseAutoFocus }) => (
  <Menu>
    <MenuTrigger asChild>
      <IconButton icon={Ellipsis} label={label} pending={items.some((item) => item.pending)} />
    </MenuTrigger>
    <MenuContent onCloseAutoFocus={onCloseAutoFocus}>
      {items.map(({ label: itemLabel, pending, ...item }) => (
        <MenuItem key={itemLabel} {...item} disabled={item.disabled || pending}>
          {itemLabel}
        </MenuItem>
      ))}
    </MenuContent>
  </Menu>
);
