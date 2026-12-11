import { useEffect } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";

/**
 * 下書きを持たないフォームを、過去のバージョンの内容で埋める。保存済みの内容は既定値に残すので、
 * 既定値との差が未保存の変更（isDirty）になる。下書きを持つフォームは useFormDraft の restored を使う。
 * values はバージョンが変わったときだけ作り直す
 *
 * @example
 * const restoredValues = useMemo(() => restored && toFormValues(restored), [restored]);
 * useRestoredValues(form, restoredValues);
 */
export function useRestoredValues<T extends FieldValues>(
  // biome-ignore lint/suspicious/noExplicitAny: フォームの変換後の型（resolver の出力）は問わない
  form: UseFormReturn<T, any, any>,
  values: T | undefined,
) {
  useEffect(() => {
    if (values) form.reset(values, { keepDefaultValues: true });
  }, [form, values]);
}
