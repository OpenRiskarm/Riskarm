import { expect, test } from "@playwright/test";
import {
  createDomain,
  loginAsRole,
  openDomainTab,
  submitFindingAndExpectLocation,
} from "./helpers";

const SQLI = "SQL インジェクション";
const ITEM_PATH = "/api/items/{id}";
const DOMAIN_URL = "https://flow.example.com";
/** 発生箇所の表示。オリジンが空のエンドポイントはドメインの URL で補う */
const ITEM_LOCATION = `GET ${DOMAIN_URL}${ITEM_PATH}`;

const OPENAPI = {
  openapi: "3.0.0",
  info: { title: "通しの検証", version: "1.0.0" },
  paths: {
    [ITEM_PATH]: {
      get: { parameters: [{ name: "id", in: "path", required: true }] },
      put: { parameters: [{ name: "id", in: "path", required: true }] },
    },
  },
};

test.describe("通しの流れ", () => {
  test("OpenAPI をインポートし、診断項目を作成してマトリクスで脆弱性ありにし、Finding を作成する", async ({
    page,
  }) => {
    await loginAsRole(page, "engineer");
    const { id: domainId } = await createDomain(page, "通しの検証", DOMAIN_URL);
    await page.goto(`/domains/${domainId}`);

    await openDomainTab(page, "エンドポイント");
    await page.getByRole("link", { name: "インポート", exact: true }).click();
    await page.getByLabel("貼り付け").fill(JSON.stringify(OPENAPI, null, 2));
    await page.getByRole("button", { name: "読み込む" }).click();
    await expect(page.getByRole("radio", { name: /新規\s*2/ })).toBeVisible();
    await page.getByRole("button", { name: "2件を登録" }).click();
    await expect(page.getByRole("region", { name: "インポートの結果" })).toContainText(
      /登録\s*2件/,
    );
    await page.getByRole("link", { name: "エンドポイントへ" }).click();

    await openDomainTab(page, "診断項目");
    await page.getByRole("button", { name: "診断項目を作成", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "診断項目の作成" });
    await dialog.getByRole("searchbox", { name: "診断観点を検索" }).fill(SQLI);
    await dialog.getByRole("checkbox", { name: new RegExp(`^${SQLI}`) }).check();
    await dialog.getByRole("checkbox", { name: "すべてのエンドポイント" }).check();
    await dialog.getByRole("button", { name: "2件を作成" }).click();
    await expect(dialog.getByText("2件を作成しました。")).toBeVisible();
    await dialog.getByRole("button", { name: "閉じる" }).click();

    await openDomainTab(page, "概要");
    const cell = page.getByRole("gridcell", {
      name: new RegExp(`^${SQLI} GET /api/items/\\{id\\}: 結果`),
    });
    await cell.click();
    await expect(page).toHaveURL(/\?test=\d+/);
    const testUrl = page.url();
    const panel = page.getByRole("complementary", { name: SQLI });
    // 画面は送信前に書き換わるので、保存の成否は応答で確かめる
    const saved = page.waitForResponse(
      (res) => res.request().method() === "PATCH" && /\/api\/test-items\/\d+$/.test(res.url()),
    );
    await panel.getByRole("radio", { name: "脆弱性あり", exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await expect(cell).toHaveAccessibleName(/結果 脆弱性あり/);

    // 診断観点の既定のテンプレートと、この診断項目の紐づけ（エンドポイントは発生箇所）を入れた状態で開く
    await panel.getByRole("link", { name: "Findingを作成" }).click();
    await expect(page).toHaveURL(/\/findings\/add\?/);
    await submitFindingAndExpectLocation(
      page,
      "{機能名}における SQL インジェクション",
      ITEM_LOCATION,
    );
    const findingPath = new URL(page.url()).pathname;

    // 診断項目を紐づけて作成したので、診断項目の関連する Finding に出る
    await page.goto(testUrl);
    await expect(
      page.getByRole("complementary", { name: SQLI }).getByRole("link", {
        name: "{機能名}における SQL インジェクション",
      }),
    ).toHaveAttribute("href", findingPath);
  });
});
