import { CircleHelp, type LucideIcon, TriangleAlert } from "lucide-react";
import type React from "react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { Button } from "./button";
import { TextField } from "./field";
import {
  DialogCancelButton,
  DialogFooter,
  DialogHeader,
  dialogBodyClass,
  ModalDialog,
} from "./modal-dialog";

export interface ConfirmOptions {
  /** 操作と対象名を含む問い。ダイアログの名前にもなる */
  title: string;
  /** 結果が題名から読み取れないときだけ書く */
  body?: React.ReactNode;
  /** 確定ボタンの動詞（「削除」「復元」など） */
  confirmLabel: string;
  /** 破壊的な操作。確定ボタンを danger にする */
  danger?: boolean;
  /**
   * 見出しのアイコン。削除は Trash2、復元は RotateCcw を渡す。
   * 省略すると、danger のとき（破棄・上書き）は TriangleAlert、それ以外は CircleHelp
   */
  icon?: LucideIcon;
  /** 取り消せない操作。この文字列を入力するまで確定できない */
  typeToConfirm?: string;
  /** 閉じた後にフォーカスを戻す要素。null を返すと開く前にフォーカスがあった要素へ戻す */
  returnFocusTo?: (confirmed: boolean) => HTMLElement | null;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

/**
 * 確認ダイアログを開き、確定なら true、キャンセル（Esc を含む）なら false で解決する。
 * ConfirmProvider（UiProvider に含まれる）の内側で使う。
 *
 * @example
 * const confirm = useConfirm();
 * if (!(await confirm({ title: `ドメイン「${name}」を削除してもよろしいですか？`, confirmLabel: "削除", danger: true, icon: ActionIcons.delete }))) return;
 */
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm は ConfirmProvider の内側で使ってください");
  return confirm;
}

interface PendingConfirm {
  id: number;
  options: ConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);
  const nextId = useRef(0);

  const confirm = useCallback<Confirm>(
    (options) =>
      new Promise<boolean>((resolve) => {
        // 開いている確認は答えないまま置き換えられるので、キャンセルとして終わらせる
        pendingRef.current?.resolve(false);
        const next = { id: nextId.current++, options, resolve };
        pendingRef.current = next;
        setPending(next);
      }),
    [],
  );

  const settle = useCallback((confirmed: boolean) => {
    pendingRef.current?.resolve(confirmed);
    pendingRef.current = null;
    setPending(null);
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && <ConfirmDialog key={pending.id} {...pending.options} onSettle={settle} />}
    </ConfirmContext.Provider>
  );
};

interface ConfirmDialogProps extends ConfirmOptions {
  onSettle: (confirmed: boolean) => void;
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  title,
  body,
  confirmLabel,
  danger = false,
  icon = danger ? TriangleAlert : CircleHelp,
  typeToConfirm,
  returnFocusTo,
  onSettle,
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  // 閉じた後のフォーカスの戻し先を答えで変えるため、答えを覚えておく
  const confirmedRef = useRef(false);
  const settle = (confirmed: boolean) => {
    confirmedRef.current = confirmed;
    onSettle(confirmed);
  };
  const titleId = useId();
  const bodyId = useId();
  const [typed, setTyped] = useState("");
  const isTypedMatch = typeToConfirm === undefined || typed.trim() === typeToConfirm.trim();

  // モーダルの間は画面内のリンクを押せないので、画面が変わるのはブラウザの戻る・進むだけ。
  // 別の画面の上に残すと、前の画面の対象を確定できてしまう
  useEffect(() => {
    const cancel = () => onSettle(false);
    window.addEventListener("popstate", cancel);
    return () => window.removeEventListener("popstate", cancel);
  }, [onSettle]);

  return (
    <ModalDialog
      aria-labelledby={titleId}
      aria-describedby={body ? bodyId : undefined}
      onDismiss={() => settle(false)}
      returnFocusTo={() => returnFocusTo?.(confirmedRef.current)}
      initialFocus={() => cancelRef.current}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (isTypedMatch) settle(true);
        }}
      >
        <DialogHeader id={titleId} icon={icon}>
          {title}
        </DialogHeader>
        {(body || typeToConfirm !== undefined) && (
          <div className={dialogBodyClass}>
            {body && (
              <div id={bodyId} className="text-sm leading-relaxed text-pretty text-text-secondary">
                {body}
              </div>
            )}
            {typeToConfirm !== undefined && (
              <TextField
                label={`確認のため「${typeToConfirm}」と入力`}
                type="text"
                autoComplete="off"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </div>
        )}
        <DialogFooter>
          <DialogCancelButton ref={cancelRef} onClick={() => settle(false)} />
          <Button
            type="submit"
            variant={danger ? "danger" : "primary"}
            disabledReason={
              isTypedMatch ? undefined : `「${typeToConfirm}」と入力すると確定できます`
            }
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </form>
    </ModalDialog>
  );
};
