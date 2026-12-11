import { contentDisposition } from "../../shared/content-disposition";

const CONTENT_TYPES = {
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
} as const;

/** ダウンロードさせる文字のファイル。ASCII だけを読むクライアント向けの名前は fallbackName に拡張子を付ける */
export const textDownload = (
  body: string,
  title: string,
  extension: keyof typeof CONTENT_TYPES,
  fallbackName: string,
) =>
  new Response(body, {
    headers: {
      "Content-Type": CONTENT_TYPES[extension],
      "Content-Disposition": contentDisposition(
        `${title}.${extension}`,
        `${fallbackName}.${extension}`,
      ),
      "Cache-Control": "private, no-store",
    },
  });
