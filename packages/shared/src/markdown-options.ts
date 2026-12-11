/**
 * 画面と報告書の Markdown の描画（client の marked）の設定。参照の判定（markdown-syntax.ts）も同じ設定で marked の字句解析を行う。
 * marked の Lexer は渡した設定のオブジェクトに書き込むので、渡すときは複製する
 */
export const MARKDOWN_RENDER_OPTIONS = { gfm: true, breaks: true } as const;
