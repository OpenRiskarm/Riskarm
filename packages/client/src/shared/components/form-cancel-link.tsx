import type React from "react";
import { useNavigate } from "react-router";
import { useClearFormDraft } from "../hooks/use-form-draft";
import { DISCARD_INPUT_TITLE } from "../hooks/use-leave-confirm";
import { ButtonLink } from "./button";
import { useConfirm } from "./confirm-dialog";

/**
 * フォームの保存の行の「キャンセル」。to へ移る。保存していない入力があれば破棄してよいかを確かめ、
 * 破棄したら draftKey の下書きも消す（戻る操作やサイドバーで離れたときは下書きを残す）。
 * pending（保存の通信中）の間は押せない。保存に失敗したときに入力を下書きから戻せるようにする。
 * useLeaveConfirm を使う画面では useLeaveConfirm が先に確認を出すので、ここでは確認しない
 *
 * @example
 * <FormFooter>
 *   <FormCancelLink to="/domains" unsaved={isDirty} draftKey={draftKey} pending={isPending} />
 *   <Button type="submit" variant="primary">保存</Button>
 * </FormFooter>
 */
export const FormCancelLink: React.FC<{
  to: string;
  unsaved: boolean;
  draftKey?: string;
  pending?: boolean;
}> = ({ to, unsaved, draftKey, pending = false }) => {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const clearDraft = useClearFormDraft();
  return (
    <ButtonLink
      to={to}
      variant="secondary"
      outline
      aria-disabled={pending || undefined}
      // ポインターで押しても欄からフォーカスを外さず、確認ダイアログでキャンセルしたときに、フォーカスが外れた欄の検証を出さない
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        if (pending) {
          event.preventDefault();
          return;
        }
        if (!unsaved || event.defaultPrevented) return;
        // 新しいタブで開く操作は今の画面を離れない
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void confirm({
          title: DISCARD_INPUT_TITLE,
          confirmLabel: "破棄して移動",
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          if (draftKey) clearDraft(draftKey);
          navigate(to);
        });
      }}
    >
      キャンセル
    </ButtonLink>
  );
};
