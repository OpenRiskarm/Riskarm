import { Tooltip as TooltipPrimitive } from "radix-ui";
import type React from "react";
import { useCallback, useRef, useState } from "react";
import { useDialogContainer } from "../hooks/use-dialog-container";

interface TooltipProps {
  /** 空のときは何も出さない。出す・出さないを切り替えても子の DOM は作り直さない */
  content?: React.ReactNode;
  /** 1つの要素。ref と hover/focus のイベントを受け取れること */
  children: React.ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  /** 開閉を呼び出し側で持つとき（クリックで開くなど）に渡す */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * 起点を押しても開く。hover の無いタッチ操作で補足を読めるようにする。
   * 押すと閉じる既定の動きを止め、閉じるのは Esc・外側の操作・フォーカスが外れたときにする
   */
  openOnPress?: boolean;
  /**
   * 起点の中の data-tooltip-label の要素が見えている間は開かない。
   * 置き場所（表など）が狭いときだけ文字を隠してアイコンだけにするボタンで、文字が見えているときに同じ文を重ねない
   */
  hideWhenLabelShown?: boolean;
}

/** hover と focus で補足を出す。アプリのルートにある UiProvider が必要 */
export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = "top",
  open: controlledOpen,
  onOpenChange,
  openOnPress = false,
  hideWhenLabelShown = false,
}) => {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  // Radix は開いている起点の pointerdown で、こちらの onPointerDown の直後に同期で閉じる通知を出す。
  // openOnPress では、その1回だけを無視する（押したまま外へ動かしたときなどの通知は従来どおり閉じる）
  const ignoreNextCloseRef = useRef(false);
  const handleOpenChange = (next: boolean) => {
    if (
      next &&
      hideWhenLabelShown &&
      triggerRef.current?.querySelector("[data-tooltip-label]")?.checkVisibility()
    ) {
      return;
    }
    const ignore = !next && ignoreNextCloseRef.current;
    ignoreNextCloseRef.current = false;
    if (!ignore) setOpen(next);
  };
  const [anchorRef, dialogContainer] = useDialogContainer();
  const triggerRef = useRef<Element | null>(null);
  const setTriggerRef = useCallback(
    (trigger: Element | null) => {
      triggerRef.current = trigger;
      anchorRef(trigger);
    },
    [anchorRef],
  );
  const hasContent = content !== undefined && content !== null && content !== "";
  // 内容が無い間に focus や hover で開いた状態は、Radix が閉じる通知を出さないので残る。
  // 残すと、後で内容が付いたとき（押せない理由が付いたときなど）に勝手に開くので戻す
  if (!hasContent && uncontrolledOpen) setUncontrolledOpen(false);
  return (
    <TooltipPrimitive.Root open={open && hasContent} onOpenChange={handleOpenChange}>
      <TooltipPrimitive.Trigger
        asChild
        ref={setTriggerRef}
        // pointerdown は止めない（WebKit のタッチ操作では、止めると click が起きない）。
        // click の既定の動きを止めると、Radix の「押したら閉じる」処理が呼ばれない
        onPointerDown={
          openOnPress
            ? () => {
                // 閉じている起点では Radix が通知を出さないので、次の閉じる通知を無視するフラグを立てない
                ignoreNextCloseRef.current = open;
              }
            : undefined
        }
        onClick={
          openOnPress
            ? (event) => {
                event.preventDefault();
                setOpen(true);
              }
            : undefined
        }
      >
        {children}
      </TooltipPrimitive.Trigger>
      {hasContent && (
        <TooltipPrimitive.Portal container={dialogContainer}>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            collisionPadding={8}
            // 起点を押したときの開閉は起点の側で決める（押して開く「?」を、押した瞬間に閉じさせない）
            onPointerDownOutside={(event) => {
              if (triggerRef.current?.contains(event.target as Node)) event.preventDefault();
            }}
            className="z-50 max-w-xs border border-border-strong bg-surface-strong px-2 py-1 text-sm leading-relaxed text-text-primary shadow-lg"
          >
            {content}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      )}
    </TooltipPrimitive.Root>
  );
};
