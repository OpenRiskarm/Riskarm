import type React from "react";
import { createContext, useLayoutEffect, useRef } from "react";

/** 囲んだフォームの入力が止められているか。fieldset の disabled が効かない部品（Markdown エディタ）が読む */
export const FormDisabledContext = createContext(false);

/**
 * フォームの中身をまとめて入力不可にする（保存中など）。入力欄とボタンは fieldset の disabled で、
 * Markdown エディタは FormDisabledContext で止める。見た目の配置には影響しない。
 * 送信ボタンは外に置く（disabled になるとフォーカスが外れる。押せないことは pending で示す）。
 * 入力欄で Enter を押して送信したときは、止まる前にフォーカスをフォームの送信ボタンへ移す。
 * <form> の外に置くときは form にフォームの id を渡す（止めたときのフォーカスの移し先をそのフォームから探す。
 * 中の入力欄はフォームに属さないので、Enter で送信されない）。
 *
 * @example
 * <form onSubmit={...}>
 *   <DisabledFieldset disabled={isSaving}>…入力欄…</DisabledFieldset>
 *   <Button type="submit" variant="primary" pending={isSaving}>保存</Button>
 * </form>
 */
export const DisabledFieldset: React.FC<{
  disabled: boolean;
  form?: string;
  children: React.ReactNode;
}> = ({ disabled, form, children }) => {
  const ref = useRef<HTMLFieldSetElement>(null);
  // DOM に disabled が付いた直後、ブラウザがフォーカスを外す前に移す
  useLayoutEffect(() => {
    const fieldset = ref.current;
    if (!disabled || !fieldset?.contains(document.activeElement)) return;
    // form 属性で外に置いた送信ボタンも探せるよう、querySelector ではなく elements から探す
    Array.from(fieldset.form?.elements ?? [])
      .find(
        (element): element is HTMLButtonElement =>
          element instanceof HTMLButtonElement && element.type === "submit",
      )
      ?.focus();
  }, [disabled]);
  return (
    <fieldset ref={ref} disabled={disabled} form={form} className="contents">
      <FormDisabledContext.Provider value={disabled}>{children}</FormDisabledContext.Provider>
    </fieldset>
  );
};
