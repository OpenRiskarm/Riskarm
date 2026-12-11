import { useCallback, useState } from "react";

/**
 * フォーム内の複数エディタのうち、どれかが画像をアップロード中かを集計する。
 * アップロード中は保存ボタンに渡す無効の理由を返す
 */
export function useUploadingState() {
  const [count, setCount] = useState(0);
  const onUploadingChange = useCallback(
    (uploading: boolean) => setCount((n) => Math.max(0, n + (uploading ? 1 : -1))),
    [],
  );
  const isUploading = count > 0;
  return {
    isUploading,
    onUploadingChange,
    saveBlockedReason: isUploading ? "画像のアップロードが終わると保存できます" : undefined,
  };
}
