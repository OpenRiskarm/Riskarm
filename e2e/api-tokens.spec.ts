import { expect, type Page, test } from "@playwright/test";
import { loginAsRole } from "./helpers";

async function checkWithToken(page: Page, token: string): Promise<number> {
  return page.evaluate(async (token) => {
    const res = await fetch("/api/auth/check", { headers: { Authorization: `Bearer ${token}` } });
    return res.status;
  }, token);
}

test("APIトークンを作成して API を呼び、削除すると使えなくなる", async ({ page }) => {
  const name = `e2e-${Date.now()}`;
  await loginAsRole(page, "engineer");

  // サイドバーのユーザー名から個人設定の画面へ移り、APIトークンのタブを開く
  await page.getByRole("link", { name: "engineer", exact: true }).click();
  await page.getByRole("link", { name: "APIトークン", exact: true }).click();
  // 遷移は startTransition で描画されるので、URL が変わっても前の一覧が残ることがある。
  // 前の一覧の「名前で検索」に入力しないよう、トークンの画面の見出しが出てから入力する
  await expect(page.getByRole("heading", { name: "トークンの作成" })).toBeVisible();
  await page.getByRole("textbox", { name: /^名前/ }).fill(name);
  await page.getByRole("button", { name: "トークンを作成" }).click();

  const tokenField = page.getByLabel("トークン", { exact: true });
  await expect(tokenField).toHaveValue(/^rk_/);
  const token = await tokenField.inputValue();
  expect(await checkWithToken(page, token)).toBe(200);

  await page.getByRole("button", { name: `APIトークン「${name}」の操作` }).click();
  await page.getByRole("menuitem", { name: "削除" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "削除" }).click();
  await expect(page.getByRole("cell", { name, exact: true })).not.toBeVisible();
  expect(await checkWithToken(page, token)).toBe(401);
});
