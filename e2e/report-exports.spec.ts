import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { createDomain, loginAsRole } from "./helpers";

async function download(page: Page, button: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 90_000 }),
    page.getByRole("button", { name: button }).click(),
  ]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

test.describe("報告書の設定と出力", () => {
  test("文章を追加して付録を外すと、プレビューに反映される", async ({ page }) => {
    await loginAsRole(page, "engineer");
    // ほかのテストが使う seed のドメインの構成を変えないよう、専用のドメインを作る
    const { id } = await createDomain(page, "報告書の設定");

    await page.goto(`/domains/${id}/report/settings`);
    await page.getByRole("button", { name: "文章を追加" }).click();
    await page.getByLabel("題名", { exact: true }).fill("はじめに");
    await page.locator(".cm-content").click();
    await page.keyboard.type("本書は診断の結果をまとめたものです。");
    await page.getByRole("checkbox", { name: "付録を含める" }).uncheck();
    await page.getByRole("button", { name: "文章 はじめに を上へ移動" }).click();
    await page.getByRole("button", { name: "設定を保存" }).click();
    await expect(page.getByText(/保存しました/)).toBeVisible();

    await page.goto(`/domains/${id}/report`);
    await expect(page.locator("[data-report-ready]")).toBeVisible();
    await expect(page.getByRole("heading", { name: "はじめに" })).toBeVisible();
    await expect(page.getByText("本書は診断の結果をまとめたものです。")).toBeVisible();
    await expect(page.getByRole("heading", { name: "付録" })).toHaveCount(0);
  });

  test("システム設定でアップロードした SVG のロゴが、報告書の各ページのヘッダーに出る", async ({
    page,
  }) => {
    await loginAsRole(page, "admin");
    await page.goto("/settings");
    await page.getByLabel("ロゴの画像").setInputFiles({
      name: "logo.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="50"><rect width="200" height="50" fill="#fff"/></svg>',
      ),
    });
    const deleteLogo = page.getByRole("button", { name: "ロゴを削除" });
    await expect(deleteLogo).not.toHaveAttribute("aria-disabled");
    await page.getByRole("button", { name: "設定を保存" }).click();
    await expect(page.getByText(/保存しました/)).toBeVisible();

    try {
      await page.goto("/domains/1/report");
      await expect(page.locator("[data-report-ready]")).toBeVisible();
      const logo = page.locator('thead img[src*=".svg"]').first();
      await expect(logo).toBeVisible();
      expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(200);
    } finally {
      // ほかのテストの報告書にロゴを残さない
      await page.goto("/settings");
      await page.getByRole("button", { name: "ロゴを削除" }).click();
      await page.getByRole("button", { name: "設定を保存" }).click();
      await expect(page.getByText(/保存しました/)).toBeVisible();
    }
  });

  test("報告書の Markdown は zip、脆弱性リストは形式ごとの CSV と横向きの PDF で保存できる", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await loginAsRole(page, "engineer");

    await page.goto("/domains/1/report");
    await expect(page.locator("[data-report-ready]")).toBeVisible();
    const zip = await download(page, "Markdown（zip）");
    expect(zip.name).toMatch(/\.zip$/);
    expect(zip.bytes.subarray(0, 2).toString("latin1")).toBe("PK");

    await page.goto("/domains/1/vulnerabilities");
    await expect(page.getByRole("table", { name: "脆弱性リスト" })).toBeVisible();
    const csv = await download(page, "CSV");
    expect(csv.name).toMatch(/\.csv$/);
    // Excel が UTF-8 と判別できるよう BOM を付ける
    expect([...csv.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.bytes.subarray(3).toString("utf8")).toMatch(
      /^番号,脆弱性名称,危険度,パス,パラメータ名,備考\r\n/,
    );

    await page.getByRole("radio", { name: "概要・再現手順付き" }).click();
    await expect(page).toHaveURL(/[?&]columns=detailed\b/);
    await expect(page.getByRole("columnheader", { name: "再現手順" })).toBeVisible();
    const detailedCsv = await download(page, "CSV");
    expect(detailedCsv.bytes.subarray(3).toString("utf8")).toMatch(
      /^番号,脆弱性名称,危険度,パス,パラメータ名,概要,再現手順,備考\r\n/,
    );

    const pdf = await download(page, "PDFダウンロード");
    const text = pdf.bytes.toString("latin1");
    // 横の紙面は、A4 縦の紙面を回して表示する
    const pages = (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages).toBeGreaterThan(0);
    expect((text.match(/\/Rotate 90\b/g) ?? []).length).toBe(pages);
  });
});
