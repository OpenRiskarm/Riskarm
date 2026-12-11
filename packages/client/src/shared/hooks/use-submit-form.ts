import { useCallback } from "react";
import { useNavigate } from "react-router";
import type { DraftSubmission } from "./use-form-draft";
import { useMountedRef } from "./use-mounted-ref";

interface SubmitFormOptions<T> {
  /** フォームが送信を始めたときに作った後始末 */
  submission: DraftSubmission;
  save: () => Promise<T>;
  /** 保存した後に移る画面 */
  destination: (saved: T) => string;
  /**
   * 保存に失敗したとき（通知と記録は MutationCache が行う）。mounted が false なら画面を離れた後で、
   * 画面に案内を出せないので通知で知らせる
   */
  onError?: (error: unknown, context: { mounted: boolean }) => void;
}

/**
 * フォームの保存の手順。保存に成功したら下書きを消し（画面を離れていても消す）、
 * 画面が開いたままなら保存した内容の画面へ移る。応答の前に別の画面へ移っていたら、そこから動かさない。
 *
 * @example
 * const submitForm = useSubmitForm();
 * const handleSubmit = (data, submission) =>
 *   submitForm({ submission, save: () => mutation.mutateAsync(data), destination: (saved) => `/x/${saved.id}` });
 */
export function useSubmitForm() {
  const navigate = useNavigate();
  const mounted = useMountedRef();
  return useCallback(
    async <T>({ submission, save, destination, onError }: SubmitFormOptions<T>) => {
      let saved: T;
      try {
        saved = await save();
      } catch (error) {
        onError?.(error, { mounted: mounted.current });
        return;
      }
      submission.clear();
      if (mounted.current) navigate(destination(saved));
    },
    [navigate, mounted],
  );
}
