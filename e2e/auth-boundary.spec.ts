import { expect, test } from "@playwright/test";
import { loginAsRole } from "./helpers";

test.describe("権限境界・アクセス制限 (Auth Boundary)", () => {
  test("未認証アクセスのリダイレクトおよび一般ユーザーの管理者機能ブロック", async ({ page }) => {
    await page.goto("/domains");
    await page.waitForURL(/.*\/login/);

    await page.goto("/settings");
    await page.waitForURL(/.*\/login/);

    await loginAsRole(page, "engineer");

    const nav = page.getByRole("navigation", { name: "メイン" });

    // 一般ユーザー向けのナビが描画されてから、管理用リンクが無いことを確かめる
    await expect(nav.getByRole("link", { name: "担当Finding", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "システム設定", exact: true })).not.toBeVisible();
    await expect(nav.getByRole("link", { name: "ユーザー", exact: true })).not.toBeVisible();
    await expect(
      nav.getByRole("link", { name: "削除済みアイテム", exact: true }),
    ).not.toBeVisible();

    await page.goto("/settings");
    await page.waitForURL(/.*\/domains/);

    await page.goto("/users");
    await page.waitForURL(/.*\/domains/);

    await page.goto("/admin/deleted-items");
    await page.waitForURL(/.*\/domains/);
  });

  test("担当外ユーザーによる進捗変更および編集の制限", async ({ page }) => {
    // seed の Finding 1 は COMPLETED で、担当者は engineer（reviewer は担当外）
    await loginAsRole(page, "reviewer");

    await page.goto("/findings/1");
    await expect(page.getByRole("heading", { name: "SQLインジェクション脆弱性" })).toBeVisible();

    // 進捗のボタンは出すが押せず、フォーカスすると動かせる人を示す
    const revert = page.getByRole("button", { name: "診断中に戻す" });
    await expect(revert).toHaveAttribute("aria-disabled", "true");
    await revert.focus();
    await expect(page.getByRole("tooltip")).toHaveText("担当者・管理者が戻せます");
    await expect(page.getByRole("button", { name: "レビューを完了" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(page.getByRole("link", { name: "編集", exact: true })).not.toBeVisible();
    await expect(page.getByRole("button", { name: /削除/ })).not.toBeVisible();
  });
});
