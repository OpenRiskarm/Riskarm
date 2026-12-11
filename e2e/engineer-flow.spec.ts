import { expect, test } from "@playwright/test";
import { loginAsRole, openDomainTab, openFirstDomain } from "./helpers";

test.describe("診断員フロー (Engineer Flow)", () => {
  test("ログイン、テンプレートを適用した Finding の作成、進捗更新 (NOT_STARTED -> WIP -> COMPLETED)", async ({
    page,
  }) => {
    await loginAsRole(page, "engineer");
    await expect(page).toHaveURL(/.*\/domains/);

    await openFirstDomain(page);
    await expect(page).toHaveURL(/.*\/domains\/\d+/);

    await openDomainTab(page, "Finding");
    await page.getByRole("link", { name: "Findingを作成" }).click();
    await expect(page).toHaveURL(/.*\/domains\/\d+\/findings\/add/);

    await page.getByRole("button", { name: "テンプレートから挿入" }).click();
    const templateDialog = page.getByRole("dialog", { name: "テンプレートから挿入" });
    const templateSearch = templateDialog.getByRole("searchbox", { name: "テンプレートを検索" });
    await expect(templateSearch).toBeFocused();
    await templateSearch.fill("における SQL インジェクション");
    // 一覧の題名は先頭の「{機能名}における」を除いて出す。ダブルクリックで挿入する
    await templateDialog.getByRole("option", { name: /SQL インジェクション$/ }).dblclick();
    await expect(page.getByLabel("タイトル", { exact: true })).toHaveValue(
      "{機能名}における SQL インジェクション",
    );
    await expect(
      page.getByText(`テンプレート「{機能名}における SQL インジェクション」を挿入しました`),
    ).toBeVisible();

    const onePixelPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    // エディタごとに画像入力があるので、説明欄のものに限定する
    const descriptionEditor = page.getByRole("group", { name: "説明", exact: true });
    const description = descriptionEditor.getByRole("textbox", { name: "説明", exact: true });
    await descriptionEditor.getByLabel("画像を挿入", { exact: true }).setInputFiles({
      name: "evidence.png",
      mimeType: "image/png",
      buffer: onePixelPng,
    });
    await expect(description).toContainText(/!\[\]\(\/api\/attachments\/[^)]+\)/);

    // 発生箇所: 未登録のエンドポイントをその場で登録して選ぶ
    const endpointPath = `/e2e/${Date.now()}`;
    const endpointButton = page.getByRole("button", { name: /^発生箇所 1 エンドポイント/ });
    await endpointButton.click();
    await page.getByRole("combobox", { name: "検索", exact: true }).fill(`POST ${endpointPath}`);
    await page.getByRole("option", { name: /を新規作成/ }).click();
    const endpointDialog = page.getByRole("dialog", { name: "エンドポイントの追加" });
    await expect(endpointDialog.getByLabel("パス")).toHaveValue(endpointPath);
    await endpointDialog.getByRole("button", { name: "エンドポイントを追加", exact: true }).click();
    await expect(endpointDialog).toBeHidden();
    await expect(endpointButton).toBeFocused();
    await expect(endpointButton).toContainText(new RegExp(`^POST \\S*${endpointPath}$`));
    await page.getByLabel("発生箇所 1 パラメータ").fill("id");

    await page.getByRole("button", { name: "Findingを作成" }).click();

    await page.waitForURL(/.*\/findings\/\d+/);
    await expect(page.locator('[aria-current="step"]')).toHaveText("未着手");
    await expect(page.getByText(new RegExp(`^POST \\S*${endpointPath}（id）$`))).toBeVisible();

    const startBtn = page.getByRole("button", { name: "診断を開始" });
    await startBtn.click();
    await expect(page.locator('[aria-current="step"]')).toHaveText("診断中");

    const completeBtn = page.getByRole("button", { name: "レビューを依頼" });
    await completeBtn.click();
    await expect(page.locator('[aria-current="step"]')).toHaveText("レビュー待ち");
  });
});
