import { beforeEach, describe, expect, it, vi } from "vitest";

const pw = vi.hoisted(() => ({
  launch: vi.fn(),
  limits: vi.fn(),
}));
vi.mock("@cloudflare/playwright", () => pw);

import { PDFDocument, PDFName } from "pdf-lib";
import { A4_PORTRAIT } from "./pdf-page-size";
import { BrowserPdfRenderer, PdfRenderError } from "./pdf-renderer";

/** Chrome が A4 横で出力する 1 ページの PDF */
async function chromeLandscapePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([841.92, 594.96]);
  return doc.save();
}

async function reportWithDestinations(remediationPage = 2): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const pages = [doc.addPage(), doc.addPage()];
  doc.catalog.set(
    PDFName.of("Dests"),
    doc.context.obj({
      "finding-1": [pages[0]?.ref, "XYZ", 0, 700, null],
      "remediation-1": [pages[remediationPage - 1]?.ref, "XYZ", 0, 500, null],
    }),
  );
  return Buffer.from(await doc.save());
}

const URL_ = "https://riskarm.test/domains/1/report";

function createFakeBrowser(marker: { error: boolean; text?: string } = { error: false }) {
  const styleHandle = { evaluate: vi.fn() };
  const page = {
    goto: vi.fn(),
    addStyleTag: vi.fn(async (_style: { content: string }) => styleHandle),
    waitForSelector: vi.fn(async () => ({
      getAttribute: vi.fn(async (name: string) =>
        name === "data-report-error" && marker.error ? "" : null,
      ),
      textContent: vi.fn(async () => `${marker.text ?? ""}再試行ドメインの詳細に戻る`),
      $: vi.fn(async (selector: string) =>
        selector === "[data-error-message]" ? { textContent: async () => marker.text ?? "" } : null,
      ),
    })),
    waitForLoadState: vi.fn(),
    evaluate: vi.fn(async (expression: string) =>
      expression.includes("data-report-page-target") ? ([] as string[]) : true,
    ),
    waitForFunction: vi.fn(),
    pdf: vi.fn(async () => Buffer.from(await chromeLandscapePdf())),
  };
  const context = {
    addInitScript: vi.fn(),
    newPage: vi.fn(async () => page),
  };
  const browser = { newContext: vi.fn(async () => context), close: vi.fn(async () => {}) };
  return { browser, context, page, styleHandle };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("BrowserPdfRenderer", () => {
  it("実際のリンク先を画面へ反映し、ページが安定したPDFだけを返す", async () => {
    const { browser, page } = createFakeBrowser();
    page.evaluate.mockImplementation(async (expression) =>
      expression.includes("data-report-page-target") ? ["finding-1", "remediation-1"] : true,
    );
    page.pdf.mockResolvedValue(await reportWithDestinations());
    pw.launch.mockResolvedValue(browser);
    await new BrowserPdfRenderer({} as Fetcher).render(URL_, "tok");
    expect(page.pdf).toHaveBeenCalledTimes(2);
    expect(page.evaluate).toHaveBeenCalledWith(expect.stringContaining('"remediation-1":2'));
    expect(page.waitForFunction).toHaveBeenCalledWith(
      expect.stringContaining("data-report-pagination"),
      undefined,
      { timeout: 30000 },
    );
  });
  it("ページ番号は画像を隠したPDFで計測し、出力するPDFは画像を戻してから取得する", async () => {
    const { browser, page, styleHandle } = createFakeBrowser();
    page.evaluate.mockImplementation(async (expression) =>
      expression.includes("data-report-page-target") ? ["finding-1"] : true,
    );
    const pdfCalls: { hidden: boolean }[] = [];
    page.pdf.mockImplementation(async () => {
      const hidden =
        page.addStyleTag.mock.calls.some(([style]) =>
          style.content.includes("visibility: hidden"),
        ) && styleHandle.evaluate.mock.calls.length === 0;
      pdfCalls.push({ hidden });
      return reportWithDestinations();
    });
    pw.launch.mockResolvedValue(browser);
    await new BrowserPdfRenderer({} as Fetcher).render(URL_, "tok");
    expect(pdfCalls).toEqual([{ hidden: true }, { hidden: false }]);
  });
  it("リンク先が無ければ画像を隠さず1回だけ取得する", async () => {
    const { browser, page } = createFakeBrowser();
    pw.launch.mockResolvedValue(browser);
    await new BrowserPdfRenderer({} as Fetcher).render(URL_, "tok");
    expect(page.pdf).toHaveBeenCalledTimes(1);
    expect(page.addStyleTag).not.toHaveBeenCalledWith({
      content: expect.stringContaining("visibility: hidden"),
    });
  });
  it("番号記入後に改ページが変わったPDFは生成失敗とし、ブラウザを閉じる", async () => {
    const { browser, page } = createFakeBrowser();
    page.evaluate.mockImplementation(async (expression) =>
      expression.includes("data-report-page-target") ? ["finding-1", "remediation-1"] : true,
    );
    page.pdf
      .mockResolvedValueOnce(await reportWithDestinations())
      .mockResolvedValueOnce(await reportWithDestinations(1));
    pw.launch.mockResolvedValue(browser);
    await expect(new BrowserPdfRenderer({} as Fetcher).render(URL_, "tok")).rejects.toThrow(
      "改ページが変わりました",
    );
    expect(browser.close).toHaveBeenCalled();
  });
  it("存在しないリンク先の番号は確定せず失敗する", async () => {
    const { browser, page } = createFakeBrowser();
    page.evaluate.mockImplementation(async (expression) =>
      expression.includes("data-report-page-target") ? ["finding-99"] : true,
    );
    pw.launch.mockResolvedValue(browser);
    await expect(new BrowserPdfRenderer({} as Fetcher).render(URL_, "tok")).rejects.toThrow(
      "finding-99",
    );
    expect(page.pdf).toHaveBeenCalledTimes(1);
    expect(browser.close).toHaveBeenCalled();
  });
  it("描画先ホストだけに通信を限定したブラウザで PDF を作り、終わったらセッションごと閉じる", async () => {
    const { browser, context, page } = createFakeBrowser();
    pw.launch.mockResolvedValue(browser);
    const binding = {} as Fetcher;

    const pdf = await new BrowserPdfRenderer(binding).render(URL_, "tok");

    // 付録の A4 横のページは A4 縦の紙面に回して返す（詳細は pdf-page-size.test.ts）
    const [rendered] = (await PDFDocument.load(pdf)).getPages();
    expect(rendered?.getSize()).toEqual({ width: A4_PORTRAIT[0], height: A4_PORTRAIT[1] });
    expect(rendered?.getRotation().angle).toBe(90);
    expect(pw.launch).toHaveBeenCalledWith(binding, {
      guardrails: { allowedDomains: ["riskarm.test"] },
    });
    expect(context.addInitScript).toHaveBeenCalledWith(expect.any(Function), [
      "riskarm_token",
      "tok",
    ]);
    expect(page.goto).toHaveBeenCalledWith(URL_, expect.anything());
    expect(page.pdf).toHaveBeenCalledWith({
      printBackground: true,
      preferCSSPageSize: true,
      outline: true,
      tagged: true,
    });
    // 無料枠はセッションが開いている時間で消費されるので、待機させずに閉じる
    expect(browser.close).toHaveBeenCalled();
  });

  it("画面がエラー表示になったら待たずに failed で失敗させ、ブラウザを閉じる", async () => {
    const { browser, page } = createFakeBrowser({ error: true, text: "読み込み失敗" });
    pw.launch.mockResolvedValue(browser);

    const err = await new BrowserPdfRenderer({} as Fetcher).render(URL_, "tok").catch((e) => e);

    expect(err).toBeInstanceOf(PdfRenderError);
    expect(err.kind).toBe("failed");
    expect(err.message).toBe("レポート画面がエラーを表示しました: 読み込み失敗");
    expect(page.pdf).not.toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
  });

  it("429 を rate_limited にし、次に取得できるまでの時間を添える。その他は failed", async () => {
    pw.launch.mockRejectedValueOnce(
      new Error("Unable to create new browser: code: 429: message: Rate limit exceeded"),
    );
    pw.limits.mockResolvedValueOnce({
      activeSessions: [],
      maxConcurrentSessions: 3,
      allowedBrowserAcquisitions: 0,
      timeUntilNextAllowedBrowserAcquisition: 12_300,
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const limited = await new BrowserPdfRenderer({} as Fetcher).render(URL_, "t").catch((e) => e);
    expect(limited).toBeInstanceOf(PdfRenderError);
    expect(limited.kind).toBe("rate_limited");
    expect(limited.retryAfterSeconds).toBe(13);

    pw.launch.mockRejectedValueOnce(new Error("boom"));
    const failed = await new BrowserPdfRenderer({} as Fetcher).render(URL_, "t").catch((e) => e);
    expect(failed.kind).toBe("failed");
    expect(failed.message).toContain("boom");
  });

  it("描画中の失敗は、メッセージに 429 を含んでいても rate_limited にしない", async () => {
    const { browser, page } = createFakeBrowser();
    pw.launch.mockResolvedValue(browser);
    page.goto.mockRejectedValueOnce(
      new Error(
        'page.goto: Timeout 30000ms exceeded. navigating to "https://riskarm.test/domains/429/report"',
      ),
    );

    const err = await new BrowserPdfRenderer({} as Fetcher)
      .render("https://riskarm.test/domains/429/report", "t")
      .catch((e) => e);

    expect(err.kind).toBe("failed");
    expect(pw.limits).not.toHaveBeenCalled();
  });

  it("画面の目印は報告書のエラー表示だけを見る（トーストなど他の alert では失敗させない）", async () => {
    const { browser, page } = createFakeBrowser();
    pw.launch.mockResolvedValue(browser);

    await new BrowserPdfRenderer({} as Fetcher).render(URL_, "t");

    expect(page.waitForSelector).toHaveBeenCalledWith(
      "[data-report-ready], [data-report-error]",
      expect.anything(),
    );
  });

  it("limits() が失敗しても元の 429 を握りつぶさない", async () => {
    pw.launch.mockRejectedValueOnce(new Error("code: 429: message: Rate limit exceeded"));
    pw.limits.mockRejectedValueOnce(new Error("limits unavailable"));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const err = await new BrowserPdfRenderer({} as Fetcher).render(URL_, "t").catch((e) => e);

    expect(err.kind).toBe("rate_limited");
    expect(err.message).toContain("Rate limit exceeded");
    expect(err.retryAfterSeconds).toBeUndefined();
  });
});
