import { expect, test } from "@playwright/test";
import { callApi, createDomain, loginAsRole } from "./helpers";

test("エンドポイントをオリジン・パラメータ・登録方法で検索できる", async ({ page }) => {
  await loginAsRole(page, "engineer");
  const { id: domainId } = await createDomain(page, "検索の検証", "https://filter.example.com");
  const endpointsPath = `/api/domains/${domainId}/endpoints`;
  // オリジンが空の行はドメインのオリジンで照合する
  await callApi(page, "POST", endpointsPath, { method: "GET", path: "/own" });
  await callApi(page, "POST", endpointsPath, {
    method: "GET",
    path: "/other",
    origin: "https://api.other.example",
    parameters: [{ name: "token", in: "query", required: false }],
  });
  await callApi(page, "POST", `${endpointsPath}/import`, {
    endpoints: [{ method: "POST", path: "/imported", source: "openapi" }],
  });

  await page.goto(`/domains/${domainId}/endpoints`);
  const table = page.getByRole("table", { name: "エンドポイント一覧" });
  const expectPaths = async (paths: string[]) => {
    for (const path of ["/own", "/other", "/imported"]) {
      const cell = table.getByText(path, { exact: true });
      if (paths.includes(path)) await expect(cell).toBeVisible();
      else await expect(cell).toBeHidden();
    }
  };
  await expectPaths(["/own", "/other", "/imported"]);

  const origin = page.getByRole("searchbox", { name: "オリジンで検索" });
  await origin.fill("filter.example");
  await expectPaths(["/own", "/imported"]);
  await origin.fill("");

  const parameters = page.getByRole("searchbox", { name: "パラメータで検索" });
  await parameters.fill("tok");
  await expectPaths(["/other"]);
  await parameters.fill("");

  await page.getByRole("combobox", { name: "登録方法で検索" }).selectOption("OpenAPI");
  await expectPaths(["/imported"]);
  await expect(page).toHaveURL(/source=openapi/);
});
