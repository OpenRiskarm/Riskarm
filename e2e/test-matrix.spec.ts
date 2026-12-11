import { expect, test } from "@playwright/test";
import { loginAsRole, openDomainTab } from "./helpers";

const CSRF = "クロスサイト・リクエストフォージェリ（CSRF）";
/** 数字キーと結果の対応（マトリクスの割当と同じ順） */
const RESULT_KEYS = { 未判定: "1", 問題なし: "2", 要確認: "3", 脆弱性あり: "4" } as const;
type ResultLabel = keyof typeof RESULT_KEYS;

test.describe("診断項目マトリクス", () => {
  test("セルからパネルで結果を変えると保存され、数字キーでも設定できる", async ({ page }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/domains");
    await page.getByRole("link", { name: "Example Corp WebApp" }).first().click();
    await openDomainTab(page, "概要");

    const cell = page.getByRole("gridcell", {
      name: new RegExp(`^${CSRF} PUT /api/users/\\{id\\}: 結果`),
    });
    // 他のテストや前回の実行で変わっていても動くよう、開始時の値を読んでから別の値を選ぶ
    const initialName = (await cell.getAttribute("aria-label")) ?? "";
    const initial = (Object.keys(RESULT_KEYS) as ResultLabel[]).find((label) =>
      initialName.includes(`結果 ${label}、`),
    );
    if (!initial) throw new Error(`セルの結果を読み取れません: ${initialName}`);
    const next: ResultLabel = initial === "要確認" ? "問題なし" : "要確認";

    await cell.click();
    await expect(page).toHaveURL(/\?test=\d+/);
    const testId = new URL(page.url()).searchParams.get("test");
    const isPatchOfThisItem = (res: { url(): string; request(): { method(): string } }) =>
      res.request().method() === "PATCH" && res.url().endsWith(`/api/test-items/${testId}`);
    const panel = page.getByRole("complementary", { name: CSRF });
    await expect(panel).toBeVisible();

    const saved = page.waitForResponse(isPatchOfThisItem);
    await panel.getByRole("radio", { name: next, exact: true }).click();
    await expect(cell).toHaveAccessibleName(new RegExp(`結果 ${next}`));
    expect((await saved).ok()).toBe(true);

    await page.reload();
    await expect(cell).toHaveAccessibleName(new RegExp(`結果 ${next}`));

    // 開始時の値に数字キーで戻す
    const restored = page.waitForResponse(isPatchOfThisItem);
    await cell.focus();
    await page.keyboard.press(RESULT_KEYS[initial]);
    await expect(cell).toHaveAccessibleName(new RegExp(`結果 ${initial}`));
    expect((await restored).ok()).toBe(true);

    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "キーボード操作" })).toBeVisible();
  });

  test("パネルの結果の欄で矢印キーを押しても保存せず、選んだときだけ保存する", async ({ page }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/domains");
    await page.getByRole("link", { name: "Example Corp WebApp" }).first().click();
    await openDomainTab(page, "概要");

    await page
      .getByRole("gridcell", { name: new RegExp(`^${CSRF} PUT /api/users/\\{id\\}: 結果`) })
      .click();
    const panel = page.getByRole("complementary", { name: CSRF });
    const result = panel.getByRole("radiogroup", { name: "結果" });
    const checked = result.getByRole("radio", { checked: true });
    const before = await checked.textContent();

    const patches: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH") patches.push(request.url());
    });
    await checked.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    await expect(checked).not.toBeFocused();
    // 矢印キーはフォーカスを移すだけで、選択中の値は変わらない
    await expect(result.getByRole("radio", { checked: true })).toHaveText(before ?? "");
    // 送られるなら矢印キーの直後に出るので、少し待ってから要求の有無を確かめる
    await page.waitForTimeout(500);
    expect(patches).toEqual([]);
  });

  test("セルの表示を結果と進捗で切り替え、URL に残す", async ({ page }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/domains");
    await page.getByRole("link", { name: "Example Corp WebApp" }).first().click();
    await openDomainTab(page, "概要");

    const legend = page.getByRole("list", { name: "凡例" });
    await expect(legend).toContainText("脆弱性あり");
    await page.getByRole("radio", { name: "進捗", exact: true }).click();
    await expect(page).toHaveURL(/show=progress/);
    await expect(legend).toContainText("診断中");
    await expect(legend).not.toContainText("脆弱性あり");
    await page.reload();
    await expect(page.getByRole("radio", { name: "進捗", exact: true })).toBeChecked();
  });
});
