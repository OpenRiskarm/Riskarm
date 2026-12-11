import { REPORT_RENDER_VERSION } from "@riskarm/shared";
import type { Context } from "hono";
import { createFactory } from "hono/factory";
import { type AppEnv, resolveAppBaseUrl } from "../../app";
import { CONFIG_ERROR, requireSecret } from "../../lib/env";
import { authenticatedUser } from "../../middleware/auth";
import { contentDisposition } from "../../shared/content-disposition";
import { zValidator } from "../../shared/validator";
import { issueToken } from "../auth/token";
import { DOMAIN_NOT_FOUND } from "../domains/query";
import { FINDING_NOT_FOUND } from "../findings/query";
import { loadDomainReport, loadFindingReport } from "./load";
import { PAGE_SIZE_VERSION } from "./pdf-page-size";
import { PdfRenderError } from "./pdf-renderer";
import {
  domainReportParamSchema,
  findingReportParamSchema,
  vulnerabilityListQuerySchema,
} from "./schema";
import { loadVulnerabilityList, vulnerabilityListTable } from "./vulnerability-list";

const factory = createFactory<AppEnv>();

// 描画 1 回分だけ使えればよい。ブラウザ側に残っても害が小さいよう短くする
const RENDER_TOKEN_TTL_SECONDS = 5 * 60;
// 1 日のブラウザ時間の上限など、次に取得できる時刻が返ってこないときの目安
const DEFAULT_RETRY_AFTER_SECONDS = 60;

type ReportTarget = {
  kind: "domain" | "finding" | "vulnerabilities";
  /** R2 のキーとログに使う。脆弱性リストは形式ごとに分けて保存する */
  id: number | string;
  title: string;
  data: unknown;
  /** SPA のプレビュー画面のパス */
  previewPath: string;
};

export const getDomainReportPdfHandler = factory.createHandlers(
  zValidator("param", domainReportParamSchema),
  async (c) => {
    const { domainId } = c.req.valid("param");
    const report = await loadDomainReport(c.get("db"), authenticatedUser(c), domainId);
    if (!report) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    return respondWithReportPdf(c, {
      kind: "domain",
      id: domainId,
      title: report.title,
      data: report,
      previewPath: `/domains/${domainId}/report`,
    });
  },
);

export const getFindingReportPdfHandler = factory.createHandlers(
  zValidator("param", findingReportParamSchema),
  async (c) => {
    const { findingId } = c.req.valid("param");
    const report = await loadFindingReport(c.get("db"), authenticatedUser(c), findingId);
    if (!report) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }
    return respondWithReportPdf(c, {
      kind: "finding",
      id: findingId,
      title: report.title,
      data: report,
      previewPath: `/findings/${findingId}/report`,
    });
  },
);

export const getVulnerabilityListPdfHandler = factory.createHandlers(
  zValidator("param", domainReportParamSchema),
  zValidator("query", vulnerabilityListQuerySchema),
  async (c) => {
    const { domainId } = c.req.valid("param");
    const { columns } = c.req.valid("query");
    const list = await loadVulnerabilityList(c.get("db"), authenticatedUser(c), domainId);
    if (!list) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    return respondWithReportPdf(c, {
      kind: "vulnerabilities",
      id: `${domainId}-${columns}`,
      title: list.title,
      // 紙面に出る値だけで判定する。標準の形式では、説明や再現手順を変えても描画し直さない
      data: {
        title: list.title,
        settings: list.settings,
        table: vulnerabilityListTable(list.rows, columns),
      },
      previewPath: `/domains/${domainId}/vulnerabilities${columns === "basic" ? "" : `?columns=${columns}`}`,
    });
  },
);

/**
 * R2 に 1 世代だけ保存した PDF を、報告書データとクライアントのビルドが同じなら返す。
 * 変わっていれば Browser Rendering で描画し直して保存する（無料枠のブラウザ時間を節約する）。
 */
async function respondWithReportPdf(c: Context<AppEnv>, target: ReportTarget) {
  const renderer = c.get("pdfRenderer");
  const storage = c.get("storage");
  if (!renderer || !storage) {
    return c.json({ error: "この環境ではPDF生成は無効です" }, 503);
  }
  const baseUrl = resolveAppBaseUrl(c.env);
  if (!baseUrl) {
    console.error("[report-pdf] APP_BASE_URL が未設定のため、描画するレポート画面を決められません");
    return c.json({ error: "この環境ではPDF生成は無効です（APP_BASE_URL 未設定）" }, 503);
  }

  const user = authenticatedUser(c);
  // authRequired が検証済みなので通常は欠けない。欠けていれば設定ミスとして 500 を返す
  let secret: string;
  try {
    secret = requireSecret(c.env, "JWT_SECRET");
  } catch (err) {
    console.error("[report-pdf] 設定エラー:", err);
    return c.json({ error: CONFIG_ERROR.jwtSecret }, 500);
  }

  const key = `report-pdfs/${target.kind}/${target.id}.pdf`;
  const headers = {
    "Content-Type": "application/pdf",
    "Content-Disposition": contentDisposition(`${target.title}.pdf`, "report.pdf"),
    "Cache-Control": "private, no-store",
  };

  // pnpm dev:remote ではローカルの Worker が、デプロイ済みの画面を描画させる。
  // ハッシュに使う index.html（ローカルの dist）と描画される画面が一致しないので、キャッシュを使わない
  const cacheable = new URL(c.req.url).origin === new URL(baseUrl).origin;
  const shell = cacheable ? await readSpaShell(c) : undefined;
  if (shell === SHELL_NOT_BUILT) {
    // 描画するのはこの Worker が配信する画面なので、ビルドが無ければ描画も 30 秒待って失敗するだけ
    console.error("[report-pdf] 描画する画面のビルド（dist/index.html）がありません");
    return c.json(
      {
        error:
          "この環境ではPDF生成は無効です（画面のビルドがありません。pnpm build を実行してください）",
      },
      503,
    );
  }
  const hash = shell === undefined ? undefined : await computeCacheHash(target, shell);

  if (hash) {
    const cached = await storage.get(key);
    if (cached?.customMetadata?.hash === hash) {
      return new Response(cached.data, { headers: { ...headers, "X-Report-Cache": "hit" } });
    }
    if (cached?.data instanceof ReadableStream) {
      await cached.data.cancel();
    }
  }

  // shortcut: 同じレポートへの要求が同時に来ると二重に描画する（無料枠では片方が 429）。
  // 頻発するなら R2 のロックオブジェクトか Durable Object で直列化する
  let pdf: Uint8Array;
  try {
    const token = await issueToken(user, secret, RENDER_TOKEN_TTL_SECONDS);
    pdf = await renderer.render(`${baseUrl}${target.previewPath}`, token);
  } catch (err) {
    console.error(`[report-pdf] ${target.kind}/${target.id} の描画に失敗しました:`, err);
    if (err instanceof PdfRenderError && err.kind === "rate_limited") {
      const retryAfter = err.retryAfterSeconds;
      c.header("Retry-After", String(retryAfter || DEFAULT_RETRY_AFTER_SECONDS));
      return c.json(
        {
          error: retryAfter
            ? `PDF生成の上限に達しました。${retryAfter}秒ほど待ってから再試行してください`
            : "PDF生成の上限に達しました。しばらくしてから再試行してください",
        },
        429,
      );
    }
    return c.json({ error: "PDFの生成に失敗しました。時間をおいて再試行してください" }, 502);
  }

  if (!hash) {
    return new Response(pdf, { headers: { ...headers, "X-Report-Cache": "bypass" } });
  }
  try {
    await storage.put(key, pdf, "application/pdf", { hash });
  } catch (err) {
    // ブラウザ時間を使って作った PDF なので、保存に失敗してもユーザーには返す
    console.error(`[report-pdf] ${target.kind}/${target.id} を R2 に保存できませんでした:`, err);
    return new Response(pdf, { headers: { ...headers, "X-Report-Cache": "store-failed" } });
  }
  return new Response(pdf, { headers: { ...headers, "X-Report-Cache": "miss" } });
}

/**
 * 報告書データと SPA の index.html（ハッシュ付きの JS/CSS 名を含む）から、キャッシュのキーを作る。
 * 添付画像は UUID のキーで中身が変わらないので、Markdown 内の URL が同じなら同じ画像になる。
 */
async function computeCacheHash(target: ReportTarget, shell: string): Promise<string> {
  const source = JSON.stringify({
    kind: target.kind,
    data: target.data,
    shell,
    pageSize: PAGE_SIZE_VERSION,
    renderer: REPORT_RENDER_VERSION,
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const SHELL_NOT_BUILT = Symbol("SHELL_NOT_BUILT");

/**
 * SPA の index.html。ハッシュに含め、クライアントのビルドが変わったら PDF を作り直す。
 * 読めなければ undefined（キャッシュを使わない）。ASSETS 自体が無い環境（テスト）は空文字。
 */
async function readSpaShell(
  c: Context<AppEnv>,
): Promise<string | undefined | typeof SHELL_NOT_BUILT> {
  if (!c.env.ASSETS) {
    return "";
  }
  try {
    const res = await c.env.ASSETS.fetch(new URL("/", c.req.url));
    if (res.status === 404) {
      await res.body?.cancel();
      return SHELL_NOT_BUILT;
    }
    if (!res.ok) {
      console.warn(`[report-pdf] index.html を取得できませんでした: ${res.status}`);
      return undefined;
    }
    return await res.text();
  } catch (err) {
    console.warn("[report-pdf] index.html を取得できませんでした:", err);
    return undefined;
  }
}
