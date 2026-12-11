import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { callApi, loginAsRole, openDomainTab, openFirstDomain } from "./helpers";

test("スキャン記録を追加し、結果のファイルを添付・ダウンロードし、エンドポイントのパネルから開ける", async ({
  page,
}) => {
  await loginAsRole(page, "engineer");
  await openFirstDomain(page);
  await expect(page).toHaveURL(/\/domains\/\d+$/);
  const domainId = Number(new URL(page.url()).pathname.split("/")[2]);

  const path = `/e2e/scan/${Date.now()}`;
  const endpoint = await callApi<{ id: number; label: string }>(
    page,
    "POST",
    `/api/domains/${domainId}/endpoints`,
    { method: "GET", path },
  );
  const tool = `nuclei-${Date.now()}`;

  await openDomainTab(page, "スキャン");
  await page.getByRole("button", { name: "スキャン記録を追加", exact: true }).click();
  const newPanel = page.getByRole("complementary", { name: "スキャン記録の追加" });
  await newPanel.getByRole("button", { name: /ツール/ }).click();
  await page.getByRole("combobox", { name: "検索", exact: true }).fill(tool);
  await page.getByRole("option", { name: `「${tool}」を新規作成` }).click();
  await newPanel.getByLabel("コマンド・設定").fill("nuclei -u https://example.com");
  await newPanel.getByRole("button", { name: "対象エンドポイントを追加" }).click();
  await newPanel.getByRole("button", { name: /^対象エンドポイント 1(?!.*を削除)/ }).click();
  await page.getByRole("option", { name: endpoint.label }).click();
  await newPanel.getByRole("button", { name: "スキャン記録を追加", exact: true }).click();

  // 作成した記録が開き直され、ファイルを添付できる
  const panel = page.getByRole("complementary", { name: tool, exact: true });
  const content = '{"findings":[{"template":"xss"}]}';
  const filesSection = panel.getByRole("region", { name: "ファイル" });
  await filesSection.locator('input[type="file"]').setInputFiles({
    name: "結果.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
  const fileRow = filesSection.getByRole("listitem").filter({ hasText: "結果.json" });
  await expect(fileRow).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await fileRow.getByRole("button", { name: "結果.json をダウンロード" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("結果.json");
  expect(await readFile(await download.path(), "utf8")).toBe(content);

  await expect(
    page.getByRole("table", { name: "スキャン記録一覧" }).getByRole("link", { name: tool }),
  ).toBeVisible();

  // エンドポイントのパネルに、そのエンドポイントを対象にした記録を出す
  await page.goto(`/domains/${domainId}/endpoints?endpoint=${endpoint.id}`);
  const endpointPanel = page.getByRole("complementary", { name: `GET ${path}`, exact: true });
  await endpointPanel.getByRole("link", { name: tool }).click();
  await expect(page).toHaveURL(new RegExp(`/domains/${domainId}/scans\\?scan=\\d+`));
  await expect(page.getByRole("complementary", { name: tool, exact: true })).toBeVisible();
});
