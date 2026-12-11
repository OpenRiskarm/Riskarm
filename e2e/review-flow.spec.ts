import { expect, test } from "@playwright/test";
import { loginAsRole, logout, openDomainTab } from "./helpers";

test.describe("レビューフロー (Review Flow)", () => {
  test("レビュアー割当、レビュー完了遷移、報告書プレビューおよび印刷確認", async ({ page }) => {
    await loginAsRole(page, "admin");
    await page.goto("/domains");
    // 他のテストが作ったドメインは一覧の先頭に来るので、seed のドメインを名前で開く
    await page.getByRole("link", { name: "Example Corp WebApp" }).first().click();
    await page.waitForURL(/.*\/domains\/\d+/);

    const domainUrl = page.url();
    const domainReportUrl = `${domainUrl}/report`;
    await openDomainTab(page, "Finding");

    // レビューできる（レビュー待ちの）Finding を開く。他のテストが作った Finding の並び順に依存しない
    const reviewStatus = page
      .locator("tbody tr")
      .getByText("レビュー待ち", { exact: true })
      .first();
    // 行の余白は一覧の横にパネルを開き、パネルの「ページで開く」から詳細画面へ移る
    await reviewStatus.click();
    await page.getByRole("complementary").getByRole("link", { name: "ページで開く" }).click();
    await page.waitForURL(/.*\/findings\/\d+$/);
    const findingUrl = page.url();

    // レビュアーは選んだ時点で保存する
    const reviewerSaved = page.waitForResponse(
      (res) => res.url().endsWith("/assign-reviewer") && res.request().method() === "PUT",
    );
    await page
      .getByRole("complementary", { name: "Findingの情報" })
      .getByRole("button", { name: /^レビュアー( |$)/ })
      .click();
    await page.getByRole("option", { name: "reviewer", exact: true }).click();
    expect((await reviewerSaved).status()).toBe(200);

    await logout(page);

    await loginAsRole(page, "reviewer");

    await page.goto(findingUrl);
    const reviewCompleteBtn = page.getByRole("button", { name: "レビューを完了" });
    await expect(reviewCompleteBtn).toBeVisible();
    await reviewCompleteBtn.click();
    await expect(page.locator('[aria-current="step"]')).toHaveText("レビュー完了");

    await page.goto(domainReportUrl);
    await expect(page.locator(".report-preview-root")).toBeVisible({
      timeout: 10000,
    });

    const printBtn = page.getByRole("button", { name: /印刷/ });
    await expect(printBtn).toBeVisible();
    await printBtn.click();

    const isPrintCalled = await page.evaluate(
      () => (window as unknown as { __printCalled: boolean }).__printCalled,
    );
    expect(isPrintCalled).toBe(true);
  });
});
