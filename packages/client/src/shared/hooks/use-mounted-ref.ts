import { useEffect, useRef } from "react";

/**
 * コンポーネントがマウントされているかを持つ ref。保存の応答のように、画面を閉じた後に届く処理で
 * 画面の操作（移動や表示の更新）だけを止めるときに使う。後始末（下書きの削除など）は止めない。
 *
 * @example
 * const mounted = useMountedRef();
 * await mutation.mutateAsync(values);
 * submission.clear();
 * if (mounted.current) navigate(...);
 */
export function useMountedRef(): { readonly current: boolean } {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
