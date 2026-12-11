import { expect, type Locator, type Page, test } from "@playwright/test";
import { callApi, loginAsRole } from "./helpers";

/** 他のテストに影響しないよう、専用の Finding を API で作成する */
async function createFinding(page: Page, title: string) {
  return callApi<{ id: number; version: number }>(page, "POST", "/api/domains/1/findings", {
    title,
    severity: "中",
    feasibility: "中",
    locations: [{ endpointId: 2, parameter: "id" }],
    reproductionSteps: ["Step 1"],
    references: [],
  });
}

/** scope（パネルや情報の列）の担当者・レビュアーの欄で人を選び、保存の応答を待つ */
async function chooseUser(
  page: Page,
  scope: Locator,
  field: "担当者" | "レビュアー",
  username: string,
) {
  const saved = page.waitForResponse(
    (res) => /\/api\/findings\/\d+\/assign/.test(res.url()) && res.request().method() === "PUT",
  );
  // ボタンの名前はラベルの後ろに選択中の表示名が続く
  await scope.getByRole("button", { name: new RegExp(`^${field}( |$)`) }).click();
  await page.getByRole("option", { name: username, exact: true }).click();
  expect((await saved).status()).toBe(200);
}

test.describe("Finding の担当者・レビュアー", () => {
  test("一覧のパネルで担当者を選ぶと、その場で保存する", async ({ page }) => {
    await loginAsRole(page, "admin");
    const title = `パネル担当者 ${Date.now()}`;
    const { id } = await createFinding(page, title);

    await page.goto(`/findings?finding=${id}`);
    const panel = page.getByRole("complementary", { name: title });
    await expect(panel).toBeVisible();

    await chooseUser(page, panel, "担当者", "engineer");
    await expect(panel.getByRole("button", { name: "担当者 engineer", exact: true })).toHaveText(
      "engineer",
    );
    // 一覧の行も新しい担当者を示す
    await expect(page.getByRole("row", { name: new RegExp(title) })).toContainText("engineer");
  });

  test("編集画面でレビュアーを変えた後に保存しても競合にならない", async ({ page }) => {
    await loginAsRole(page, "admin");
    const title = `編集中のレビュアー ${Date.now()}`;
    const { id } = await createFinding(page, title);

    await page.goto(`/findings/${id}/edit`);
    await expect(page.getByLabel("タイトル", { exact: true })).toHaveValue(title);

    await chooseUser(
      page,
      page.getByRole("complementary", { name: "Findingの情報" }),
      "レビュアー",
      "reviewer",
    );
    await page.getByLabel("タイトル", { exact: true }).fill(`${title} 更新`);
    const updated = page.waitForResponse(
      (res) => res.url().endsWith(`/api/findings/${id}`) && res.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Findingを保存" }).click();

    expect((await updated).status()).toBe(200);
    await page.waitForURL(new RegExp(`/findings/${id}$`));
    await expect(page.getByRole("heading", { name: `${title} 更新`, level: 1 })).toBeVisible();
    await expect(page.getByText("更新の競合が検知されました")).toHaveCount(0);
  });
});
