// CodeMirror に依存しない画像ファイルの処理。エディタを読み込まない画面（設定のロゴ）からも使う

/** ファイル名を画像の代替テキストにする。拡張子と、記法を壊す文字（角括弧・\・`・改行）を除く */
export function imageAlt(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replace(/[[\]\\`\r\n]/g, "");
}

/**
 * 入力したキャプションを、書いたとおりに表示される画像の代替テキストにする。
 * 書式（* _ ~）・リンク（[ ] ( )）・表の区切り（|）・文字参照（&）になる文字をエスケープし、改行と前後の空白を除く
 * @example `![${captionAltText("__init__.py")}](url)` // ![\_\_init\_\_.py](url)
 */
export function captionAltText(caption: string): string {
  return caption
    .replace(/[\r\n]+/g, " ")
    .trim()
    .replace(/[\\`*_~[\]()<|]/g, "\\$&")
    .replace(/&/g, "&amp;");
}

/** アップロードの失敗の詳細をログに残し、画面に出す文言を返す */
export function uploadFailureMessage(file: File, error: unknown): string {
  console.error(`画像のアップロードに失敗しました: ${file.name}`, error);
  const reason = error instanceof Error ? error.message : String(error);
  return `${file.name} のアップロードに失敗しました: ${reason}`;
}
