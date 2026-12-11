import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { loginAsRole } from "./helpers";

const PDF_BUTTON = { name: "PDFダウンロード" };

async function openDomainReport(page: Page) {
  await loginAsRole(page, "engineer");
  await page.goto("/domains/1/report");
  await expect(page.locator("[data-report-ready]")).toBeVisible();
}

test.describe("サーバーPDF", () => {
  test("Browser Rendering で生成した PDF をダウンロードし、2 回目は R2 から返す", async ({
    page,
  }, testInfo) => {
    // 冷えたブラウザの起動と描画に時間がかかる（ローカルは wrangler dev が Chromium で動かす）
    test.setTimeout(120_000);
    await openDomainReport(page);

    const [download, first] = await Promise.all([
      page.waitForEvent("download", { timeout: 90_000 }),
      page.waitForResponse((res) => res.url().endsWith("/api/reports/domains/1/pdf"), {
        timeout: 90_000,
      }),
      page.getByRole("button", PDF_BUTTON).click(),
    ]);
    expect(first.status()).toBe(200);
    // 前回の PDF は実行前に消している（ローカルは e2e:prepare が R2 を作り直す。E2E_BASE_URL のときは、実行する側が R2 の report-pdfs/domain/1.pdf を事前に削除する）ので、必ず描画する。
    // 再試行では 1 回目に保存した PDF が返る
    if (testInfo.retry === 0) expect(first.headers()["x-report-cache"]).toBe("miss");
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // 概要と Finding の少なくとも 2 ページになる（改ページされないと 1 ページになる）
    const pdf = bytes.toString("latin1");
    expect((pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBeGreaterThan(1);
    // プリンターが A4 と見なすよう、付録の横のページも A4 縦の紙面を回して表示する
    const mediaBoxes = [...pdf.matchAll(/\/MediaBox\s*\[([^\]]*)\]/g)].map(([, box]) =>
      (box ?? "").trim().split(/\s+/).map(Number),
    );
    expect(mediaBoxes.length).toBeGreaterThan(1);
    for (const box of mediaBoxes) expect(box).toEqual([0, 0, 595.28, 841.89]);
    expect((pdf.match(/\/Rotate 90\b/g) ?? []).length).toBeGreaterThan(0);

    const [second] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith("/api/reports/domains/1/pdf")),
      page.getByRole("button", PDF_BUTTON).click(),
    ]);
    expect(second.status()).toBe(200);
    expect(second.headers()["x-report-cache"]).toBe("hit");
  });
});

/** PDF の各ページの向き（P = 縦、L = 横）をページ順に並べる */
function pageOrientations(pdf: Buffer): string {
  return [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)]
    .map(([, width, height]) => (Number(width) < Number(height) ? "P" : "L"))
    .join("");
}

test.describe("報告書の印刷のページ構成", () => {
  const emptyAppendix = {
    scope: [],
    testResults: [],
    flows: [],
    authz: { roles: [], endpoints: [], cells: [] },
  };
  const scope = [
    {
      id: 1,
      method: "GET",
      origin: "https://example.com",
      path: "/a",
      progressCounts: { NOT_STARTED: 1, WIP: 0, COMPLETED: 0, BLOCKED: 0, SKIPPED: 0 },
    },
  ];

  /** 実際の応答の Finding と付録だけを差し替えて、サーバーの PDF と同じ印刷の設定で描画する */
  async function printWith(
    page: Page,
    override: {
      findings?: unknown[];
      appendix: unknown;
      config?: unknown;
      generatedOn?: string;
      surveyItems?: string[];
    },
  ) {
    await page.route("**/api/reports/domains/1", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const { surveyItems = [], ...sections } = override;
      await route.fulfill({
        response,
        json: { ...body, domain: { ...body.domain, surveyItems }, findings: [], ...sections },
      });
    });
    await openDomainReport(page);
    return pageOrientations(await page.pdf({ printBackground: true, preferCSSPageSize: true }));
  }

  test("空の指摘事項を挟んでも続きの文章を同じページに置く", async ({ page }) => {
    const text = (title: string) => ({ kind: "text", title, body: "本文", pageBreakBefore: false });
    const config = {
      layout: "standard",
      author: "",
      sections: [
        text("文章A"),
        { kind: "findings" },
        text("文章B"),
        { kind: "summary" },
        { kind: "appendix", enabled: false },
      ],
    };
    expect(await printWith(page, { appendix: emptyAppendix, config })).toBe("PP");
  });

  test("概要に続く文章は空の章や無効の付録を挟んでも改ページしない", async ({ page }) => {
    const text = (title: string) => ({ kind: "text", title, body: "本文", pageBreakBefore: false });
    const config = {
      layout: "standard",
      author: "",
      sections: [
        { kind: "summary" },
        text("文章A"),
        { kind: "findings" },
        { kind: "appendix", enabled: false },
        text("文章B"),
      ],
    };
    expect(await printWith(page, { appendix: emptyAppendix, config })).toBe("P");
  });

  test("指摘0件でも診断実施項目は概要と別の紙面になる", async ({ page }) => {
    expect(await printWith(page, { appendix: emptyAppendix, surveyItems: ["認証", "認可"] })).toBe(
      "PP",
    );
  });

  test("Finding も付録も無い報告書は概要の 1 ページだけになる", async ({ page }) => {
    expect(await printWith(page, { appendix: emptyAppendix })).toBe("P");
  });

  test("付録だけ A4 横で、前後に空白のページを作らない", async ({ page }) => {
    expect(await printWith(page, { appendix: { ...emptyAppendix, scope } })).toBe("PL");
  });

  const text = (pageBreakBefore: boolean) => ({
    kind: "text",
    title: "おわりに",
    body: "本文",
    pageBreakBefore,
  });

  test("表紙付きは、表紙の 1 ページの後に概要が続く", async ({ page }) => {
    const config = {
      layout: "cover",
      author: "株式会社サンプル",
      sections: [{ kind: "summary" }, { kind: "findings" }, { kind: "appendix", enabled: true }],
    };
    expect(
      await printWith(page, { appendix: emptyAppendix, config, generatedOn: "2026-10-08" }),
    ).toBe("PP");
  });

  test("付録の後ろの文章は縦の紙面に戻り、改ページの指定が無ければ前の節に続ける", async ({
    page,
  }) => {
    const sections = (pageBreakBefore: boolean) => ({
      layout: "standard",
      author: "",
      sections: [
        { kind: "summary" },
        text(pageBreakBefore),
        { kind: "findings" },
        { kind: "appendix", enabled: true },
        text(false),
      ],
    });
    const appendix = { ...emptyAppendix, scope };
    expect(await printWith(page, { appendix, config: sections(false) })).toBe("PLP");
    expect(await printWith(page, { appendix, config: sections(true) })).toBe("PPLP");
  });
});
