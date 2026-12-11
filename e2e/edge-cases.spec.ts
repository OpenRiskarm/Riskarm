import { expect, test } from "@playwright/test";
import { callApi, loginAsRole, openDomainTab, openFirstDomain } from "./helpers";

test.describe("エッジケース・耐障害性 (Edge Cases)", () => {
  test("バリデーションエラー時の入力内容保持", async ({ page }) => {
    await loginAsRole(page, "admin");
    await page.goto("/domains");
    await openFirstDomain(page);
    await openDomainTab(page, "Finding");
    await page.getByRole("link", { name: "Findingを作成" }).click();
    await expect(page).toHaveURL(/.*\/findings\/add/);

    const testMarkdown = "これはバリデーションエラー後も保持されるべき詳細説明文です。";
    const description = page.getByRole("textbox", { name: "説明", exact: true });
    await description.fill(testMarkdown);

    await page.getByRole("button", { name: "Findingを作成" }).click();

    await expect(page).toHaveURL(/.*\/findings\/add/);
    await expect(page.getByText("タイトルを入力してください")).toBeVisible();
    await expect(description).toHaveText(testMarkdown);
  });

  test("同時更新時の楽観的ロック競合検知 (409 Conflict) と入力保持", async ({ page }) => {
    await loginAsRole(page, "admin");

    // 他のテストに影響しないよう、専用の Finding を API で作成する
    const createdFinding = await callApi<{ id: number; version: number }>(
      page,
      "POST",
      "/api/domains/1/findings",
      {
        title: "楽観的ロック検証用所見",
        status: "NOT_STARTED",
        severity: "中",
        feasibility: "中",
        locations: [{ endpointId: 2, parameter: "id" }],
        reproductionSteps: ["Step 1"],
        references: [],
      },
    );
    const testFindingId = createdFinding.id;

    await page.goto(`/findings/${testFindingId}/edit`);
    await expect(page.getByLabel("タイトル", { exact: true })).toBeVisible();

    // 別のクライアントの更新として、サーバーの version を先に進める
    await callApi(page, "PUT", `/api/findings/${testFindingId}`, {
      title: "楽観的ロック検証用所見 (API先行更新)",
      status: "NOT_STARTED",
      severity: "中",
      feasibility: "中",
      locations: [{ endpointId: 2, parameter: "id" }],
      reproductionSteps: ["Step 1"],
      references: [],
      version: createdFinding.version,
    });

    // 画面は古い version のまま保存する
    const conflictingTitle = "楽観的ロック検証用所見 (ブラウザ競合編集)";
    await page.getByLabel("タイトル", { exact: true }).fill(conflictingTitle);
    await page.getByRole("button", { name: "Findingを保存" }).click();

    await expect(page.getByText(/他のユーザーが先に更新しました/)).toBeVisible({
      timeout: 10000,
    });

    await expect(page.getByLabel("タイトル", { exact: true })).toHaveValue(conflictingTitle);
  });
});
