import { expect, test } from "@playwright/test";
import { callApi, loginAsRole } from "./helpers";

test.describe("一覧の一括削除", () => {
  test("遷移フローを 2 件選んで削除し、トーストから元に戻す", async ({ page }) => {
    await loginAsRole(page, "admin");
    await page.goto("/domains/1");
    const names = [1, 2].map((n) => `一括削除 ${Date.now()} ${n}`);
    for (const name of names) await callApi(page, "POST", "/api/domains/1/flows", { name });

    await page.goto("/domains/1/flows");
    const table = page.getByRole("table", { name: "遷移フロー一覧" });
    for (const name of names) {
      await table.getByRole("checkbox", { name: `${name} を選択` }).check();
    }
    const bar = page.getByRole("group", { name: "選択した遷移フローの一括操作" });
    await expect(bar.getByText("2件を選択中")).toBeVisible();
    await bar.getByRole("button", { name: "削除" }).click();
    // 題名に選んだ遷移フローの名前を一覧の順に並べる
    const dialog = page.getByRole("dialog", {
      name: /^遷移フロー「.+」「.+」を削除してもよろしいですか？$/,
    });
    for (const name of names) await expect(dialog).toContainText(`「${name}」`);
    await dialog.getByRole("button", { name: "削除" }).click();

    await expect(page.getByText("2件の遷移フローを削除しました")).toBeVisible();
    for (const name of names) {
      await expect(table.getByRole("link", { name, exact: true })).toHaveCount(0);
    }

    await page.getByRole("button", { name: "元に戻す" }).click();
    await expect(page.getByText("2件を元に戻しました")).toBeVisible();
    for (const name of names) {
      await expect(table.getByRole("link", { name, exact: true })).toBeVisible();
    }
  });

  test("自分が作成したスキャン記録を選んで削除する", async ({ page }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/domains/1");
    const tool = `一括削除 ${Date.now()}`;
    await callApi(page, "POST", "/api/domains/1/scan-runs", {
      tool,
      executedAt: new Date().toISOString(),
    });

    await page.goto(`/domains/1/scans?tool=${encodeURIComponent(tool)}`);
    const table = page.getByRole("table", { name: "スキャン記録一覧" });
    await table.getByRole("checkbox", { name: "このページをすべて選択" }).check();
    const bar = page.getByRole("group", { name: "選択したスキャン記録の一括操作" });
    await bar.getByRole("button", { name: "削除" }).click();
    const dialog = page.getByRole("dialog", {
      name: new RegExp(`^スキャン記録「${tool}（.+）」を削除してもよろしいですか？$`),
    });
    await expect(dialog).toContainText("元に戻せません。");
    await dialog.getByRole("button", { name: "削除" }).click();

    await expect(page.getByText("1件のスキャン記録を削除しました")).toBeVisible();
    await expect(table.getByRole("link", { name: tool })).toHaveCount(0);
  });
});
