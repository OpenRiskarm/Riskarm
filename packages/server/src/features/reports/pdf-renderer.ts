import type { Browser } from "@cloudflare/playwright";
import { REPORT_PAGINATION_EVENT } from "@riskarm/shared";
import { PDFDocument } from "pdf-lib";
import { normalizeToA4 } from "./pdf-page-size";
import { readReportPageMap } from "./pdf-pagination";

export type PdfRenderErrorKind = "rate_limited" | "failed";

export class PdfRenderError extends Error {
  /** rate_limited のとき、次にブラウザを取得できるまでの秒数（分かる場合のみ） */
  public readonly retryAfterSeconds?: number;

  constructor(
    public readonly kind: PdfRenderErrorKind,
    message: string,
    options?: ErrorOptions & { retryAfterSeconds?: number },
  ) {
    super(message, options);
    this.name = "PdfRenderError";
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export interface PdfRenderer {
  /** url のレポート画面を token でログインした状態で開き、印刷結果を PDF にする */
  render(url: string, token: string): Promise<Uint8Array>;
}

// クライアントの shared/api/client.ts と同じキー
const TOKEN_STORAGE_KEY = "riskarm_token";
const RENDER_TIMEOUT_MS = 30_000;

type Playwright = typeof import("@cloudflare/playwright");

/**
 * Cloudflare Browser Rendering で描画する。
 * @cloudflare/playwright は Workers ランタイム専用なので、テストで読み込まないよう動的 import にしている。
 *
 * セッションは使い回さず、描画ごとに launch して close で終了させる。
 * 無料枠で先に尽きるのは 1 日 10 分のブラウザ時間で、keep_alive で待機させた時間も消費されるため。
 * shortcut: 連続で描画すると「新規ブラウザは 20 秒に 1 つ」に当たり 429 になる。
 * 生成済みの PDF は R2 から返すので許容している。有料プランで頻発するなら sessions()/connect() で再利用する
 */
export class BrowserPdfRenderer implements PdfRenderer {
  constructor(private readonly binding: Fetcher) {}

  async render(url: string, token: string): Promise<Uint8Array> {
    const playwright = await import("@cloudflare/playwright");
    const browser = await this.launch(playwright, new URL(url).hostname);
    try {
      const context = await browser.newContext();
      await context.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [TOKEN_STORAGE_KEY, token],
      );
      const page = await context.newPage();
      await page.goto(url, { timeout: RENDER_TIMEOUT_MS });

      // 目印はレポート画面（*-preview-page.tsx）が付ける。トーストなど他の alert には反応しない
      const marker = await page.waitForSelector("[data-report-ready], [data-report-error]", {
        timeout: RENDER_TIMEOUT_MS,
      });
      if ((await marker.getAttribute("data-report-error")) !== null) {
        // 目印の要素は再試行や戻るのボタンも含むので、文は data-error-message の要素から取る
        const message = (await marker.$("[data-error-message]")) ?? marker;
        throw new PdfRenderError(
          "failed",
          `レポート画面がエラーを表示しました: ${(await message.textContent())?.trim()}`,
        );
      }

      await page.waitForLoadState("networkidle", { timeout: RENDER_TIMEOUT_MS });
      // 文字列で渡す。関数だと Worker の型環境に DOM が無く document を参照できない
      await page.evaluate(
        "document.fonts.ready.then(() => { if (Array.from(document.fonts).some(font => font.status === 'error')) throw new Error('報告書のフォントを読み込めませんでした'); return true; })",
      );
      // 余白は @page に任せる。margin を渡すと report-print.css の指定を上書きしてしまう
      // CSS margin boxes are unavailable in older Browser Rendering versions.
      await page.addStyleTag({
        content: "@page { @bottom-left { content: none; } @bottom-right { content: none; } }",
      });
      const options = {
        printBackground: true,
        preferCSSPageSize: true,
        outline: true,
        tagged: true,
      };
      const targets = await page.evaluate<string[]>(
        "Array.from(new Set(Array.from(document.querySelectorAll('[data-report-page-target]'), node => node.getAttribute('data-report-page-target'))))",
      );
      let pageMap: Record<string, number> | undefined;
      if (targets.length > 0) {
        // Worker のメモリ（128MB）に画像入りの PDF を何度も展開しないよう、ページ番号は画像を隠した PDF で計測する。
        // visibility は改ページ位置を変えず、描画しない画像は PDF に埋め込まれない
        const hideImages = await page.addStyleTag({
          content: "img { visibility: hidden !important; }",
        });
        const measured = await page.pdf(options);
        console.log(`[report-pdf] 計測用の PDF: ${measured.byteLength} bytes`);
        pageMap = await readReportPageMap(measured, targets);
        const serialized = JSON.stringify(pageMap);
        await page.evaluate(
          `window.dispatchEvent(new CustomEvent(${JSON.stringify(REPORT_PAGINATION_EVENT)}, {detail: ${serialized}}))`,
        );
        await page.waitForFunction(
          `document.querySelector('[data-report-pagination]')?.getAttribute('data-report-pagination') === ${JSON.stringify(serialized)}`,
          undefined,
          { timeout: RENDER_TIMEOUT_MS },
        );
        await hideImages.evaluate((node) => node.remove());
      }
      const pdf = await page.pdf(options);
      console.log(`[report-pdf] 出力する PDF: ${pdf.byteLength} bytes`);
      // 読み込みは 1 回だけにし、改ページの確認と A4 への変換で共有する
      const doc = await PDFDocument.load(pdf, { updateMetadata: false });
      if (
        pageMap &&
        JSON.stringify(await readReportPageMap(doc, targets)) !== JSON.stringify(pageMap)
      ) {
        throw new Error("ページ番号の確定後に改ページが変わりました");
      }
      // 付録の A4 横のページも、プリンターが A4 と見なす紙面にする
      return await normalizeToA4(doc, { footers: true });
    } catch (err) {
      if (err instanceof PdfRenderError) {
        throw err;
      }
      // 描画中の失敗は上限とは無関係。URL に 429 を含んでいても rate_limited にしない
      throw new PdfRenderError("failed", err instanceof Error ? err.message : String(err), {
        cause: err,
      });
    } finally {
      // launch したブラウザの close はセッションごと終了する（ブラウザ時間の消費を止める）
      await browser.close().catch((err: unknown) => {
        console.warn("[report-pdf] ブラウザを閉じられませんでした:", err);
      });
    }
  }

  private async launch(playwright: Playwright, allowedHost: string): Promise<Browser> {
    try {
      return await playwright.launch(this.binding, {
        // レポートの画面と添付画像は自分のオリジンにしかない
        guardrails: { allowedDomains: [allowedHost] },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // 上限超過は例外メッセージ中の "code: 429" で伝えられる
      if (/\bcode: 429\b/.test(message)) {
        throw await this.withRetryAfter(
          playwright,
          new PdfRenderError("rate_limited", message, { cause: err }),
        );
      }
      throw new PdfRenderError("failed", message, { cause: err });
    }
  }

  /** どの上限に当たったのかをログに残し、次に取得できるまでの時間をユーザーに返す */
  private async withRetryAfter(
    playwright: Playwright,
    err: PdfRenderError,
  ): Promise<PdfRenderError> {
    try {
      const limits = await playwright.limits(this.binding);
      console.warn("[report-pdf] Browser Rendering の上限に達しました:", limits);
      return new PdfRenderError("rate_limited", err.message, {
        cause: err.cause,
        retryAfterSeconds: Math.ceil(limits.timeUntilNextAllowedBrowserAcquisition / 1000),
      });
    } catch (limitsErr) {
      console.warn("[report-pdf] Browser Rendering の上限を取得できませんでした:", limitsErr);
      return err;
    }
  }
}
