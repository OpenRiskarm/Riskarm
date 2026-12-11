import type { LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type React from "react";
import { createContext, useContext } from "react";
import { Link } from "react-router";
import { useDialogContainer } from "../hooks/use-dialog-container";
import { popoverPanelClass } from "./styles";

type DialogContainer = ReturnType<typeof useDialogContainer>;

const MenuContainerContext = createContext<DialogContainer>([() => {}, undefined]);

/** 操作の一覧を開くメニュー。Trigger には Button / IconButton を asChild で渡す */
export const Menu: React.FC<DropdownMenu.DropdownMenuProps> = (props) => (
  <MenuContainerContext.Provider value={useDialogContainer()}>
    <DropdownMenu.Root {...props} />
  </MenuContainerContext.Provider>
);

/** 開いている間は、起点を押している間と同じ背景にする */
export const MenuTrigger: React.FC<Omit<DropdownMenu.DropdownMenuTriggerProps, "ref">> = ({
  className = "",
  ...props
}) => (
  <DropdownMenu.Trigger
    ref={useContext(MenuContainerContext)[0]}
    className={`data-[state=open]:bg-surface-active ${className}`}
    {...props}
  />
);

/** 既定は起点の下に右端をそろえて開く。画面の端に置いた起点では align で向きを変える */
export const MenuContent: React.FC<{
  children: React.ReactNode;
  align?: DropdownMenu.DropdownMenuContentProps["align"];
  /**
   * 閉じた後のフォーカスの移動。既定では開いたボタンへ戻す。
   * 項目で開いた欄へ移すときは event.preventDefault() を呼んでから移す（項目を選んだ直後は開いている間のフォーカスの制限で移せない）
   */
  onCloseAutoFocus?: (event: Event) => void;
}> = ({ children, align = "end", onCloseAutoFocus }) => (
  <DropdownMenu.Portal container={useContext(MenuContainerContext)[1]}>
    <DropdownMenu.Content
      align={align}
      sideOffset={4}
      collisionPadding={8}
      onCloseAutoFocus={onCloseAutoFocus}
      // 項目が多いとき（担当者の一覧など）は 20rem か画面に収まる高さで止め、中をスクロールさせる
      className={`${popoverPanelClass} z-50 max-h-[min(var(--radix-dropdown-menu-content-available-height),20rem)] min-w-40 overflow-y-auto p-1 text-text-primary`}
    >
      {children}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
);

type MenuItemProps = {
  icon?: LucideIcon;
  /** 削除など破壊的な操作 */
  danger?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
} & (
  | { onSelect: () => void; to?: undefined }
  /** 別の画面への移動。リンクにするので、新しいタブでも開ける */
  | { to: string; onSelect?: undefined }
);

// ハイライト中の項目は左端の選択の帯と背景で示す。ポインターを重ねてもハイライトになるので、ホバーの半分の濃さの帯は出さない
const menuItemClass =
  "selection-bar-start flex cursor-pointer items-center gap-2 px-2 py-2 text-sm outline-hidden data-highlighted:selection-bar-on data-highlighted:bg-surface-hover data-disabled:cursor-not-allowed data-disabled:opacity-50";

export const MenuItem: React.FC<MenuItemProps> = ({
  icon: Icon,
  danger = false,
  disabled,
  onSelect,
  to,
  children,
}) => {
  const content = (
    <>
      {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
      {children}
    </>
  );
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      asChild={to !== undefined}
      data-no-hover-bar
      className={`${menuItemClass} ${danger ? "text-danger-text" : "text-text-primary"}`}
    >
      {to === undefined ? content : <Link to={to}>{content}</Link>}
    </DropdownMenu.Item>
  );
};

export const MenuSeparator: React.FC = () => (
  <DropdownMenu.Separator className="my-1 h-px bg-border" />
);
