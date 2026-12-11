import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { isRemote, loginAsRole, logout, remotePassword } from "./helpers";

test.describe("管理者フロー (Admin Flow)", () => {
  test("ログインからドメインの追加、ユーザーの追加、システム設定の更新、ログアウトまでの一連フロー", async ({
    page,
  }) => {
    await loginAsRole(page, "admin");
    const nav = page.getByRole("navigation", { name: "メイン" });
    await expect(page).toHaveURL(/.*\/domains/);

    const uniqueSuffix = Date.now();
    const domainName = `E2E テストドメイン ${uniqueSuffix}`;

    await page.getByRole("link", { name: "ドメインを追加" }).click();
    await expect(page).toHaveURL(/.*\/domains\/add/);

    await page.fill('input[name="name"]', domainName);
    await page.fill('input[name="url"]', `https://e2e-${uniqueSuffix}.example.com`);
    await page.fill('textarea[name="description"]', "E2E 自動テスト用ドメイン説明文");
    await page.getByRole("button", { name: "ドメインを追加" }).click();

    await page.waitForURL(/.*\/domains$/);
    await expect(page.getByText(domainName)).toBeVisible();

    await nav.getByRole("link", { name: "ユーザー", exact: true }).click();
    await page.waitForURL(/.*\/users/);
    await page.getByRole("link", { name: "ユーザーを追加" }).click();
    await expect(page).toHaveURL(/.*\/users\/create/);

    const newUsername = `user_${uniqueSuffix}`;
    await page.getByLabel("ユーザー名", { exact: true }).fill(newUsername);
    await page
      .getByLabel("パスワード", { exact: true })
      .fill(isRemote ? remotePassword() : "NewUserPass123!");
    await page.getByRole("button", { name: "ユーザーを追加" }).click();

    await page.waitForURL(/.*\/users$/);
    // 作成完了のトーストにもユーザー名が出るので、一覧のセルに限定する
    await expect(page.getByRole("cell", { name: newUsername, exact: true })).toBeVisible();

    await nav.getByRole("link", { name: "システム設定", exact: true }).click();
    await page.waitForURL(/.*\/settings/);
    await expect(page.getByRole("heading", { name: "システム設定" })).toBeVisible();

    await page.locator('input[name="reportTitle"]').fill("脆弱性診断結果_{{domain.name}}");
    await page.locator('input[name="notFoundPrefix"]').fill("[未検出]");
    await page.getByRole("button", { name: "設定を保存" }).click();
    await expect(page.getByText(/保存しました/)).toBeVisible();

    await nav.getByRole("link", { name: "ドメイン", exact: true }).click();
    await page.waitForURL(/.*\/domains$/);

    await page.getByRole("button", { name: `ドメイン ${domainName} の操作` }).click();
    await page.getByRole("menuitem", { name: "削除" }).click();
    const deleteDialog = page.getByRole("dialog", {
      name: `ドメイン「${domainName}」を削除してもよろしいですか？`,
    });
    await expect(deleteDialog.getByRole("button", { name: "キャンセル" })).toBeFocused();
    await deleteDialog.getByRole("button", { name: "削除", exact: true }).click();
    await expect(deleteDialog).toBeHidden();
    // 確認を閉じるとメニューのボタンへフォーカスが戻り、名前を含むツールチップが出るので、表の中だけを見る
    await expect(page.getByRole("table").getByText(domainName)).not.toBeVisible();

    await nav.getByRole("link", { name: "削除済みアイテム", exact: true }).click();
    await page.waitForURL(/.*\/admin\/deleted-items/);
    await expect(page.getByText(domainName)).toBeVisible();

    await page.getByRole("button", { name: `ドメイン ${domainName} の操作` }).click();
    await page.getByRole("menuitem", { name: "復元" }).click();
    const restoreDialog = page.getByRole("dialog", {
      name: `ドメイン「${domainName}」を復元してもよろしいですか？`,
    });
    await restoreDialog.getByRole("button", { name: "復元", exact: true }).click();
    await expect(restoreDialog).toBeHidden();
    await expect(page.getByRole("table").getByText(domainName)).not.toBeVisible();

    await nav.getByRole("link", { name: "ドメイン", exact: true }).click();
    await page.waitForURL(/.*\/domains$/);
    await expect(page.getByText(domainName)).toBeVisible();

    await logout(page);
    await expect(page).toHaveURL(/.*\/login/);
  });

  test("診断観点を作成・編集し、削除して削除済みアイテムから復元する", async ({ page }) => {
    await loginAsRole(page, "admin");
    const nav = page.getByRole("navigation", { name: "メイン" });
    const title = `E2E 診断観点 ${Date.now()}`;

    await nav.getByRole("link", { name: "診断観点", exact: true }).click();
    await page.waitForURL(/.*\/perspectives$/);
    await page.getByRole("link", { name: "診断観点を作成" }).click();
    // 作成画面は Markdown エディタを遅延読み込みするので、URL が変わっても読み込みまでは一覧が表示されたままになる。
    // 一覧の「タイトルで検索」に入力しないよう、作成画面の見出しが出てから入力する
    await expect(page.getByRole("heading", { name: "診断観点の作成", level: 1 })).toBeVisible();

    await page.getByLabel("タイトル").fill(title);
    await page.getByRole("button", { name: "分類" }).click();
    await page.getByRole("combobox", { name: "検索", exact: true }).fill("E2E");
    await page.getByRole("option", { name: "「E2E」を新規作成" }).click();
    await page.getByRole("checkbox", { name: "POST" }).check();
    await page.getByRole("button", { name: "診断観点を作成" }).click();

    await page.waitForURL(/.*\/perspectives\/\d+$/);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByRole("definition").filter({ hasText: /^POST$/ })).toBeVisible();

    await page.getByRole("link", { name: "編集" }).click();
    await page.getByLabel("表示順").fill("999");
    await page.getByRole("button", { name: "診断観点を保存" }).click();
    await page.waitForURL(/.*\/perspectives\/\d+$/);
    await expect(page.getByRole("definition").filter({ hasText: /^999$/ })).toBeVisible();

    await page.getByRole("button", { name: "その他の操作" }).click();
    await page.getByRole("menuitem", { name: "削除" }).click();
    const deleteDialog = page.getByRole("dialog", {
      name: `診断観点「${title}」を削除してもよろしいですか？`,
    });
    await deleteDialog.getByRole("button", { name: "削除", exact: true }).click();
    await page.waitForURL(/.*\/perspectives$/);

    await page.goto("/admin/deleted-items/perspectives");
    await page.getByRole("button", { name: `診断観点 ${title} の操作` }).click();
    await page.getByRole("menuitem", { name: "復元" }).click();
    await page
      .getByRole("dialog", { name: `診断観点「${title}」を復元してもよろしいですか？` })
      .getByRole("button", { name: "復元", exact: true })
      .click();
    await expect(page.getByRole("link", { name: title })).toBeHidden();

    await page.goto(`/perspectives?title=${encodeURIComponent(title)}`);
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  });

  test("診断観点とテンプレートをエクスポートし、追加したものだけをインポートする", async ({
    page,
  }) => {
    await loginAsRole(page, "admin");
    await page.goto("/perspectives");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "エクスポート" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(
      /^診断観点とテンプレート-\d{4}-\d{2}-\d{2}\.json$/,
    );
    const file = JSON.parse(await readFile(await download.path(), "utf8"));
    expect(file.version).toBe(1);

    const suffix = Date.now();
    const title = `E2E インポート ${suffix}`;
    file.templates.push({ title: `${title} テンプレート` });
    file.perspectives.push({ title, defaultTemplate: `${title} テンプレート` });

    await page.getByRole("link", { name: "インポート" }).click();
    await expect(
      page.getByRole("heading", { name: "診断観点とテンプレートのインポート", level: 1 }),
    ).toBeVisible();
    await page.locator('input[type="file"]').setInputFiles({
      name: "import.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(file)),
    });
    // 登録済みと同じタイトルの行は選ばれず、追加した2件だけが選ばれる
    await page.getByRole("button", { name: "2件を登録", exact: true }).click();
    await expect(page.getByRole("region", { name: "インポートの結果" })).toContainText(
      /登録\s*2件/,
    );

    await page.goto(`/perspectives?title=${encodeURIComponent(title)}`);
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  });
});
