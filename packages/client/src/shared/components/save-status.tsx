import { Check } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { formatTime } from "../utils/date";

export const SAVE_STATUS_VISIBLE_MS = 1200;

/**
 * 選んだ時点で保存する部品の横に、保存できたことを一時的に示す。
 * element を部品の横に置き、保存が成功したら markSaved を呼ぶ。
 *
 * @example
 * const { markSaved, element } = useSaveStatus();
 * mutation.mutate(patch, { onSuccess: markSaved });
 * return <div className="flex items-center gap-2"><SegmentedControl … />{element}</div>;
 */
export function useSaveStatus(): { markSaved: () => void; element: React.ReactElement } {
  // 保存のたびに値を変え、続けて保存したときも表示の時間を数え直す
  const [savedCount, setSavedCount] = useState(0);
  const markSaved = useCallback(() => setSavedCount((count) => count + 1), []);

  useEffect(() => {
    if (savedCount === 0) return;
    const timer = setTimeout(() => setSavedCount(0), SAVE_STATUS_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [savedCount]);

  const saved = savedCount > 0;
  const element = (
    // role="status" の要素は常に置き、中身の変化を読み上げさせる
    <span role="status" className="inline-flex items-center text-success-text">
      <Check
        aria-hidden="true"
        className={`size-4 transition-opacity duration-fast motion-reduce:transition-none ${saved ? "opacity-100" : "opacity-0"}`}
      />
      {/* 続けて保存したときも読み上げるよう、保存のたびに要素を作り直す */}
      {saved && (
        <span key={savedCount} className="sr-only">
          保存しました
        </span>
      )}
    </span>
  );
  return { markSaved, element };
}

/**
 * ラベルを持つ入力欄の、ラベルの行の右端に保存の状態（useSaveStatus の element）を置く。
 * 入力欄は幅いっぱいに置き、下に並ぶ欄やボタンと右端をそろえる
 */
export const FieldWithSaveStatus: React.FC<{
  status: React.ReactElement;
  children: React.ReactNode;
}> = ({ status, children }) => (
  <div className="relative">
    {children}
    {/* ラベルの文字（text-sm）の行の高さにそろえる */}
    <span className="absolute top-0 right-0 flex h-5 items-center">{status}</span>
  </div>
);

/**
 * 保存しても同じ画面に残るフォームの、保存の行の左端に出す状態。
 * 入力が保存した内容と違えば「未保存の変更があります」、そうでなければ最後に保存した時刻を出す。
 * 保存が成功したら markSaved を呼び、他のユーザーの内容に置き換えたら clear を呼ぶ。
 *
 * @example
 * const saveResult = useSaveResultStatus(formState.isDirty);
 * mutation.mutate(data, { onSuccess: saveResult.markSaved });
 * return <FormFooter sticky={false} status={saveResult.element}>…</FormFooter>;
 */
export function useSaveResultStatus(dirty: boolean): {
  markSaved: () => void;
  clear: () => void;
  element: React.ReactElement;
} {
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const markSaved = useCallback(() => setSavedAt(new Date()), []);
  const clear = useCallback(() => setSavedAt(null), []);
  const element = (
    // role="status" の要素は常に置き、中身の変化を読み上げさせる
    <span role="status" className="inline-flex items-center gap-1 text-xs text-text-secondary">
      {dirty ? (
        "未保存の変更があります"
      ) : savedAt ? (
        <>
          <Check className="size-3.5 text-success-text" aria-hidden="true" />
          保存しました {formatTime(savedAt)}
        </>
      ) : null}
    </span>
  );
  return { markSaved, clear, element };
}
