/**
 * ダウンロードさせる Content-Disposition（RFC 6266 / 5987）。
 * filename= は ASCII だけを受け付ける古いクライアント向けで、省略すると ASCII 以外と `"` `\` を _ にした名前にする。
 *
 * @example
 * contentDisposition("結果.json") // => `attachment; filename="__.json"; filename*=UTF-8''%E7%B5%90%E6%9E%9C.json`
 */
export function contentDisposition(
  filename: string,
  asciiFallback = filename.replace(/[^\x20-\x7e]|["\\]/g, "_"),
): string {
  const encoded = encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
