import { expect, test } from "@playwright/test";
import { callApi, loginAsRole } from "./helpers";

test.describe("Finding の一括操作", () => {
  test("一覧で 2 件を選んで担当者を変え、トーストから元に戻す", async ({ page }) => {
    await loginAsRole(page, "admin");
    // 他のテストに影響しないよう、専用の Finding を作り、タイトルで一覧を限定する
    const prefix = `一括担当者 ${Date.now()}`;
    for (const n of [1, 2]) {
      await callApi(page, "POST", "/api/domains/1/findings", { title: `${prefix} ${n}` });
    }
    await page.goto(`/findings?title=${encodeURIComponent(prefix)}`);
    const table = page.getByRole("table", { name: "Finding一覧" });
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    const assigneeCells = rows.locator("td:nth-child(7)");
    await expect(assigneeCells).toHaveText(["admin", "admin"]);

    const bar = page.getByRole("group", { name: "選択したFindingの一括操作" });
    await expect(bar.getByText("2件", { exact: true })).toBeVisible();
    await table.getByRole("checkbox", { name: "このページをすべて選択" }).check();
    await expect(bar.getByText("2件を選択中")).toBeVisible();

    await bar.getByRole("button", { name: "担当者を変更" }).click();
    await page.getByRole("menuitem", { name: "engineer", exact: true }).click();
    const toast = page.getByText("2件の担当者を「engineer」にしました");
    await expect(toast).toBeVisible();
    await expect(assigneeCells).toHaveText(["engineer", "engineer"]);
    await expect(bar.getByText("2件", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "元に戻す" }).click();
    await expect(page.getByText("2件を元に戻しました")).toBeVisible();
    await expect(assigneeCells).toHaveText(["admin", "admin"]);
  });
});
