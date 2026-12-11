import { expect, test } from "@playwright/test";
import { callApi, loginAsRole } from "./helpers";

test.describe("更新履歴", () => {
  test("Finding の変更をバージョンで比べ、過去のバージョンの内容で編集して保存できる", async ({
    page,
  }) => {
    await loginAsRole(page, "admin");
    const title = `更新履歴 ${Date.now()}`;
    const created = await callApi<{ id: number; version: number }>(
      page,
      "POST",
      "/api/domains/1/findings",
      { title, description: "1行目\n2行目\n3行目", reproductionSteps: ["Step 1"], references: [] },
    );
    const id = created.id;
    await callApi(page, "PUT", `/api/findings/${id}`, {
      description: "1行目\n2行目（修正）\n3行目",
      version: created.version,
    });
    await callApi(page, "PUT", `/api/findings/${id}`, {
      title: `${title} 改`,
      version: created.version + 1,
    });

    await page.goto(`/findings/${id}`);
    await page.getByRole("button", { name: "その他の操作" }).click();
    await page.getByRole("menuitem", { name: "更新履歴" }).click();
    await page.waitForURL(new RegExp(`/findings/${id}/history`));

    // 最新のバージョン（タイトルの変更）を直前のバージョンと比べ、変わった項目だけを出す
    const versions = page.getByRole("complementary", { name: "バージョンの一覧" });
    await expect(versions.locator("a[aria-current=true]")).toContainText("v3");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["タイトル"]);

    await versions.getByRole("link", { name: /v2/ }).click();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["説明"]);
    await expect(page.getByRole("textbox", { name: "説明（変更後）" })).toContainText(
      "2行目（修正）",
    );

    await page.getByRole("link", { name: "v2 の内容で編集" }).click();
    await page.waitForURL(new RegExp(`/findings/${id}/edit$`));
    await expect(page.getByText("v2 の内容を読み込みました。")).toBeVisible();
    await expect(page.getByLabel("タイトル", { exact: true })).toHaveValue(title);

    const saved = page.waitForResponse(
      (res) => res.url().endsWith(`/api/findings/${id}`) && res.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Findingを保存" }).click();
    expect((await saved).status()).toBe(200);

    await page.goto(`/findings/${id}/history`);
    await expect(versions.locator("a[aria-current=true]")).toContainText("v4");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["タイトル"]);
  });
});
