import type { LucideIcon } from "lucide-react";
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, type ButtonProps } from "./button";
import { SectionHeadingLevelContext } from "./section-heading";
import { focusRingClass } from "./styles";
import { showToastsIn } from "./toast-host";

const SIZE_CLASS = { sm: "max-w-md", lg: "max-w-5xl", xl: "max-w-7xl" } as const;

interface ModalDialogProps extends Omit<React.ComponentProps<"dialog">, "onCancel" | "onClose"> {
  /** Esc など、ユーザーが閉じようとしたとき。閉じるかどうかは呼び出し側が state で決める */
  onDismiss: () => void;
  /** true の間は Esc でもブラウザの操作でも閉じない（保存中など） */
  preventDismiss?: boolean;
  /** 開いた直後にフォーカスする要素。省略するとブラウザが最初の操作可能な要素を選ぶ */
  initialFocus?: () => HTMLElement | null | undefined;
  /** 閉じた後にフォーカスを戻す要素。省略すると開く前にフォーカスがあった要素 */
  returnFocusTo?: () => HTMLElement | null | undefined;
  size?: keyof typeof SIZE_CLASS;
}

/**
 * フォーカスがメニューの中にあれば、そのメニューを開いたボタン（Radix のボタンは aria-controls でメニューを指す）。
 * メニューの項目で開いたダイアログを閉じるとき、項目はメニューと一緒に消えている。
 * ボタンもダイアログの間は inert なので、Radix がボタンへ戻すフォーカスは届かない
 */
function focusedMenuButton(): Element | null {
  const menu = document.activeElement?.closest('[role="menu"][id]');
  return menu ? document.querySelector(`[aria-controls="${menu.id}"]`) : null;
}

/**
 * showModal で開くモーダル。描画している間だけ開き、外すと閉じてフォーカスを戻す。
 * モーダルの間は外側が inert なので、フォーカスを戻すのは閉じた後に行い、通知（toast）はモーダルの中に出す。
 * フォームの中で開いても欄がそのフォームに属さない（Enter で送信されない）よう、body の直下に置く。
 *
 * 中身は DialogHeader・本文（dialogBodyClass）・DialogFooter に分ける。
 *
 * @example
 * {open && (
 *   <ModalDialog aria-labelledby={titleId} onDismiss={() => setOpen(false)}>
 *     <DialogHeader id={titleId} icon={ActionIcons.delete}>…</DialogHeader>
 *     <div className={dialogBodyClass}>…</div>
 *     <DialogFooter><Button variant="primary" …>閉じる</Button></DialogFooter>
 *   </ModalDialog>
 * )}
 */
export const ModalDialog: React.FC<ModalDialogProps> = ({
  onDismiss,
  preventDismiss = false,
  initialFocus,
  returnFocusTo,
  size = "sm",
  className = "",
  children,
  ...props
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // 開いたときの設定で閉じた後の動きを決める（描画のたびに effect をやり直さない）
  const focusRef = useRef({ initialFocus, returnFocusTo });
  // メニューが開いたダイアログと同じ描画で閉じてもメニューのボタンを見つけられるよう、effect でなく最初の描画時に読む
  const [menuButton] = useState(focusedMenuButton);

  // 外側は inert になるので、通知を操作でき読み上げられるようモーダルの中に出す。
  // 戻すのは dialog が DOM から外れる前（layout effect の後始末）に行う
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return dialog ? showToastsIn(dialog) : undefined;
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = menuButton ?? document.activeElement;
    dialog.showModal();
    focusRef.current.initialFocus?.()?.focus();
    return () => {
      dialog.close();
      // 指定された戻り先が DOM から外れていたら、開く前の要素へ戻す
      const target = [focusRef.current.returnFocusTo?.(), opener].find(
        (element) => element instanceof HTMLElement && element.isConnected,
      );
      if (target instanceof HTMLElement) target.focus();
    };
  }, [menuButton]);

  return createPortal(
    <dialog
      ref={dialogRef}
      {...props}
      // React のイベントは portal を越えて呼び出し側の React のツリーをたどるので、中のフォームの送信を外側のフォームへ伝えない
      onSubmit={(event) => event.stopPropagation()}
      // cancel は DOM では伝わらないが、React は portal を越えて外側のダイアログにも渡す。
      // 重ねたダイアログでは、上のダイアログのものを下のダイアログが受けないようにする
      onCancel={(event) => {
        // 取り消せない cancel の後にはブラウザが閉じるので、続く close でだけ扱い、onDismiss を 2 回呼ばない
        if (event.target !== event.currentTarget || !event.cancelable) return;
        event.preventDefault();
        if (!preventDismiss) onDismiss();
      }}
      onClose={() => {
        const dialog = dialogRef.current;
        // 開いている間に届く close は無視する。StrictMode では開く→閉じる→開くの後に最初の close が遅れて届き、
        // 上に重ねたダイアログの close も React が渡してくる
        if (!dialog || dialog.open || !dialog.isConnected) return;
        // 連続した閉じる操作（Esc など）では、ブラウザは取り消せない cancel を出して閉じてしまう。
        // 描画している間は開いておく部品なので開き直し、閉じるかどうかは onDismiss を受けた呼び出し側が決める
        // （閉じる呼び出し側では、外したときの後始末で閉じる）
        dialog.showModal();
        if (!preventDismiss) onDismiss();
      }}
      // 角丸を付けず、強い枠線と上端のアクセントの帯で画面から切り分ける
      className={`m-auto w-11/12 ${SIZE_CLASS[size]} border border-t-2 border-border-strong border-t-accent-band bg-surface-raised p-0 text-text-primary shadow-lg backdrop:bg-overlay/70 ${className}`}
    >
      <SectionHeadingLevelContext value={3}>{children}</SectionHeadingLevelContext>
    </dialog>,
    document.body,
  );
};

/** ダイアログの本文の余白 */
export const dialogBodyClass = "flex flex-col gap-4 px-6 py-4";

/**
 * ダイアログの見出しの帯。id を ModalDialog の aria-labelledby に渡す。
 * icon はダイアログの種類（削除・追加など）を示し、題名の左に置く。
 * titleRef を渡すと見出しをフォーカスできるようにする（ModalDialog の initialFocus に使う）
 */
export const DialogHeader: React.FC<{
  id: string;
  icon: LucideIcon;
  children: React.ReactNode;
  titleRef?: React.Ref<HTMLHeadingElement>;
}> = ({ id, icon: Icon, children, titleRef }) => (
  <div className="flex min-h-11 shrink-0 items-center border-b border-border bg-surface-sunken px-6 py-2">
    {/* 題名が 2 行になってもアイコンは 1 行目にそろえる */}
    <div className="flex min-w-0 items-start gap-2">
      <Icon className="mt-1 size-4 shrink-0 text-text-secondary" aria-hidden="true" />
      <h2
        ref={titleRef}
        id={id}
        tabIndex={titleRef ? -1 : undefined}
        className={`min-w-0 text-base font-semibold text-balance text-text-primary ${titleRef ? focusRingClass : ""}`}
      >
        {children}
      </h2>
    </div>
  </div>
);

/** ダイアログの下端のボタンの行。左に置くもの（件数など）は start に渡す */
export const DialogFooter: React.FC<{ children: React.ReactNode; start?: React.ReactNode }> = ({
  children,
  start,
}) => (
  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-6 py-3">
    {/* 長い文は折り返して残りの幅に収め、ボタンを次の行へ押し出さない */}
    {start && <div className="min-w-0 flex-1 basis-0">{start}</div>}
    {children}
  </div>
);

/**
 * DialogFooter のキャンセル。押しても欄からフォーカスを外さない（キーボードの操作は変えない）。
 * 欄の blur で検証（mode: "onTouched"）が走ると、エラーの文でフッターが動いて 1 回目の押下が外れるため
 */
export const DialogCancelButton: React.FC<
  Omit<ButtonProps, "variant" | "outline" | "children" | "onMouseDown">
> = (props) => (
  <Button variant="secondary" outline onMouseDown={(event) => event.preventDefault()} {...props}>
    キャンセル
  </Button>
);
