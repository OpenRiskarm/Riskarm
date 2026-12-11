// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DialogCancelButton, DialogFooter, ModalDialog } from "./modal-dialog";

describe("ModalDialog", () => {
  it("フォームの中で開いても、ダイアログの中のフォームの送信を外側のフォームへ伝えない", () => {
    const outerSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    const innerSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={outerSubmit}>
        <ModalDialog aria-label="追加" onDismiss={() => {}}>
          <form onSubmit={innerSubmit}>
            <button type="submit">追加</button>
          </form>
        </ModalDialog>
      </form>,
    );

    const dialog = screen.getByRole("dialog", { name: "追加" });
    expect(dialog.closest("form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "追加" }));
    expect(innerSubmit).toHaveBeenCalledTimes(1);
    expect(outerSubmit).not.toHaveBeenCalled();
  });

  const cancelEvent = () => new Event("cancel", { cancelable: true });

  /** onDismiss で閉じる、ふつうの呼び出し側 */
  const ClosingDialog: React.FC<{ onDismiss?: () => void; preventDismiss?: boolean }> = ({
    onDismiss,
    preventDismiss,
  }) => {
    const [open, setOpen] = useState(true);
    return open ? (
      <ModalDialog
        aria-label="追加"
        preventDismiss={preventDismiss}
        onDismiss={() => {
          onDismiss?.();
          setOpen(false);
        }}
      >
        <button type="button">追加</button>
      </ModalDialog>
    ) : null;
  };

  it("Esc では閉じるかどうかを呼び出し側に任せ、preventDismiss の間は任せない", () => {
    const onDismiss = vi.fn();
    const { rerender } = render(<ClosingDialog onDismiss={onDismiss} preventDismiss />);
    const dialog = screen.getByRole("dialog", { name: "追加" });
    expect(fireEvent(dialog, cancelEvent())).toBe(false);
    expect(onDismiss).not.toHaveBeenCalled();

    rerender(<ClosingDialog onDismiss={onDismiss} />);
    fireEvent(dialog, cancelEvent());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ブラウザが閉じたとき、onDismiss で閉じる呼び出し側は閉じ、閉じない呼び出し側と preventDismiss の間は開き直す", () => {
    const { unmount } = render(<ClosingDialog />);
    act(() => (screen.getByRole("dialog") as HTMLDialogElement).close());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    unmount();

    const onDismiss = vi.fn();
    const { rerender } = render(
      <ModalDialog aria-label="紐づけ" onDismiss={onDismiss}>
        <button type="button">適用</button>
      </ModalDialog>,
    );
    const kept = screen.getByRole("dialog", { name: "紐づけ" }) as HTMLDialogElement;
    act(() => kept.close());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(kept.open).toBe(true);

    rerender(
      <ModalDialog aria-label="紐づけ" onDismiss={onDismiss} preventDismiss>
        <button type="button">適用</button>
      </ModalDialog>,
    );
    act(() => kept.close());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(kept.open).toBe(true);
  });

  it("重ねたダイアログの Esc は、上のダイアログだけが受ける", () => {
    const outerDismiss = vi.fn();
    const innerDismiss = vi.fn();
    render(
      <ModalDialog aria-label="下" onDismiss={outerDismiss}>
        <ModalDialog aria-label="上" onDismiss={innerDismiss}>
          <button type="button">確定</button>
        </ModalDialog>
      </ModalDialog>,
    );
    const inner = screen.getByRole("dialog", { name: "上" }) as HTMLDialogElement;
    fireEvent(inner, cancelEvent());
    expect(innerDismiss).toHaveBeenCalledTimes(1);
    expect(outerDismiss).not.toHaveBeenCalled();
  });

  it("取り消せない cancel の後にブラウザが閉じても、onDismiss は 1 回だけ呼ぶ", () => {
    const onDismiss = vi.fn();
    render(
      <ModalDialog aria-label="紐づけ" onDismiss={onDismiss}>
        <button type="button">適用</button>
      </ModalDialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "紐づけ" }) as HTMLDialogElement;
    fireEvent(dialog, new Event("cancel", { cancelable: false }));
    act(() => dialog.close());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);
  });

  it("メニューの項目から開いたときは、閉じた後に消えた項目でなくメニューのボタンへフォーカスを戻す", () => {
    // 項目を選ぶと、メニューが閉じるのと同じ描画でダイアログを開く（Radix のメニューのボタンは aria-controls でメニューを指す）
    const Screen: React.FC<{ step: "menu" | "dialog" | "closed" }> = ({ step }) => (
      <>
        <button type="button" aria-controls="actions">
          その他の操作
        </button>
        {step === "menu" && (
          <div role="menu" id="actions">
            <button type="button" role="menuitem">
              削除
            </button>
          </div>
        )}
        {step === "dialog" && (
          <ModalDialog aria-label="削除の確認" onDismiss={() => {}}>
            <button type="button">キャンセル</button>
          </ModalDialog>
        )}
      </>
    );
    const { rerender } = render(<Screen step="menu" />);
    act(() => screen.getByRole("menuitem", { name: "削除" }).focus());
    rerender(<Screen step="dialog" />);
    rerender(<Screen step="closed" />);
    expect(screen.getByRole("button", { name: "その他の操作" })).toHaveFocus();
  });

  it("フッターのキャンセルを押しても欄のフォーカスを外さない（欄の blur の検証でフッターを動かさない）", () => {
    const onCancel = vi.fn();
    render(
      <ModalDialog aria-label="名前を変更" onDismiss={() => {}}>
        <DialogFooter>
          <DialogCancelButton onClick={onCancel} />
        </DialogFooter>
      </ModalDialog>,
    );
    const cancel = screen.getByRole("button", { name: "キャンセル" });
    expect(fireEvent.mouseDown(cancel)).toBe(false);
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
