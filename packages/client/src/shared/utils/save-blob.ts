const BLOB_URL_REVOKE_DELAY_MS = 1000;

/** 取得した本文をファイルとしてブラウザに保存させる */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  // Firefox は DOM に無いアンカーではダウンロードしない
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Safari は click の後で blob を読みに行くため、すぐには破棄しない
  setTimeout(() => URL.revokeObjectURL(url), BLOB_URL_REVOKE_DELAY_MS);
}
