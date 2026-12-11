import { expect, type Page, test } from "@playwright/test";
import { callApi, loginAsRole, openDomainTab } from "./helpers";

/** 画面の操作が途中で失敗しても、作成したアカウントを残さないよう API で削除する */
async function deleteCredentialByName(page: Page, username: string) {
  const credentials = await callApi<{ id: number; username: string }[]>(
    page,
    "GET",
    "/api/domains/1/credentials",
  );
  for (const credential of credentials.filter((c) => c.username === username)) {
    await callApi(page, "DELETE", `/api/credentials/${credential.id}`);
  }
}

test("診断に使うアカウントを追加・編集・削除する", async ({ page }) => {
  // 他のテストや前回の実行と重ならない名前にする。最後に削除する
  const username = `tester${Date.now()}`;
  await loginAsRole(page, "admin");
  await page.goto("/domains/1");
  await openDomainTab(page, "アカウント");

  try {
    await page.getByRole("button", { name: "アカウントを追加", exact: true }).click();
    const addPanel = page.getByRole("complementary", { name: "アカウントの追加" });
    await addPanel.getByRole("textbox", { name: "ユーザー名" }).fill(username);
    await addPanel.getByRole("textbox", { name: "パスワード" }).fill("Passw0rd!");
    await addPanel.getByRole("combobox", { name: "ロール" }).selectOption({ index: 1 });
    await addPanel.getByRole("button", { name: "使用者", exact: true }).click();
    await page.getByRole("combobox", { name: "検索", exact: true }).fill("engineer");
    await page.getByRole("option", { name: "engineer" }).click();
    await page.keyboard.press("Escape");
    await addPanel.getByRole("button", { name: "アカウントを追加" }).click();

    const panel = page.getByRole("complementary", { name: username, exact: true });
    await expect(panel).toBeVisible();
    const row = page
      .getByRole("table", { name: "アカウント一覧" })
      .getByRole("row", { name: new RegExp(username) });
    await expect(row).toContainText("Passw0rd!");
    await expect(row).toContainText("engineer");

    await panel.getByRole("textbox", { name: "パスワード" }).fill("Changed1!");
    await panel.getByRole("button", { name: "保存" }).click();
    await expect(row).toContainText("Changed1!");

    await page.reload();
    await expect(row).toContainText("Changed1!");

    await panel.getByRole("button", { name: "アカウントの操作" }).click();
    await page.getByRole("menuitem", { name: "削除" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "削除" }).click();
    await expect(row).toBeHidden();
  } finally {
    await deleteCredentialByName(page, username);
  }
});
