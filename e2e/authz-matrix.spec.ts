import { expect, type Page, test } from "@playwright/test";
import { AUTHZ_SPLIT_LINKED } from "../packages/shared/src";
import {
  authzCellOf,
  callApi,
  loginAsRole,
  openDomainTab,
  submitFindingAndExpectLocation,
} from "./helpers";

// seed で他の利用者のデータの行に分けてあるエンドポイントの、自分のデータの行
const ENDPOINT_ROW = /^GET \/api\/users\/\{id\}（自分のデータ）/;

const cellOf = (page: Page, roleName: string) => authzCellOf(page, roleName, ENDPOINT_ROW);

/** 画面の操作が途中で失敗しても、作成したロールを残さないよう API で削除する */
async function deleteRoleByName(page: Page, roleName: string) {
  const { roles } = await callApi<{ roles: { id: number; name: string }[] }>(
    page,
    "GET",
    "/api/domains/1/authz",
  );
  const role = roles.find((r) => r.name === roleName);
  if (role) await callApi(page, "DELETE", `/api/authz/roles/${role.id}`);
}

test.describe("認可マトリクス", () => {
  test("ロールを追加し、キーで期待と結果を設定して、不一致から Finding を作成する", async ({
    page,
  }) => {
    // 他のテストや前回の実行と重ならない名前にする。最後に削除する
    const roleName = `検証ロール${Date.now()}`;
    await loginAsRole(page, "admin");
    await page.goto("/domains");
    await page.getByRole("link", { name: "Example Corp WebApp" }).first().click();
    await openDomainTab(page, "認可");

    try {
      await page.getByRole("button", { name: "ロールを追加" }).click();
      const dialog = page.getByRole("dialog", { name: "ロールの追加" });
      await dialog.getByRole("textbox", { name: "ロール名" }).fill(roleName);
      await dialog.getByRole("button", { name: "ロールを追加" }).click();
      await expect(dialog).toBeHidden();
      // 追加した列のメニューのボタンへフォーカスを移す
      await expect(page.getByRole("button", { name: `ロール「${roleName}」の操作` })).toBeFocused();

      const cell = await cellOf(page, roleName);
      await expect(cell).toHaveAccessibleName(/^期待\s*未設定\s*結果\s*未確認$/);
      const isCellPut = (res: { url(): string; request(): { method(): string } }) =>
        res.request().method() === "PUT" && res.url().endsWith("/api/authz/cells");

      await cell.focus();
      let saved = page.waitForResponse(isCellPut);
      await page.keyboard.press("1");
      expect((await saved).ok()).toBe(true);
      saved = page.waitForResponse(isCellPut);
      await page.keyboard.press("Shift+Digit2");
      expect((await saved).ok()).toBe(true);
      await expect(cell).toHaveAccessibleName(/^期待\s*拒否\s*結果\s*許可\s*期待と結果が異なる$/);

      await page.reload();
      const reloaded = await cellOf(page, roleName);
      await expect(reloaded).toHaveAccessibleName(/期待と結果が異なる$/);

      await reloaded.focus();
      await page.keyboard.press("Enter");
      const panel = page.getByRole("complementary", { name: roleName });
      await panel.getByRole("link", { name: "Findingを作成" }).click();
      await expect(page).toHaveURL(/\/findings\/add\?endpointId=3&roleId=\d+&templateId=\d+$/);
      await submitFindingAndExpectLocation(
        page,
        "{機能名}におけるアクセス制御の不備",
        `GET https://example.com/api/users/{id}［ロール: ${roleName}］`,
      );

      // 作成した Finding はセルに紐づき、パネルでは作成の代わりにその Finding を開ける
      await page.goto("/domains/1/authz");
      const linked = await cellOf(page, roleName);
      await expect(linked).toHaveAccessibleName(/期待と結果が異なる\s*Findingあり$/);
      await linked.click();
      const linkedPanel = page.getByRole("complementary", { name: roleName });
      await expect(linkedPanel.getByRole("link", { name: /アクセス制御の不備/ })).toBeVisible();
      await expect(linkedPanel.getByRole("link", { name: "Findingを作成" })).toHaveCount(0);
      await linkedPanel.getByRole("button", { name: "閉じる" }).click();
      // メニューの操作の後は、列見出しのメニューのボタンへフォーカスを戻す
      const menu = page.getByRole("button", { name: `ロール「${roleName}」の操作` });
      await menu.click();
      await page.getByRole("menuitem", { name: "左へ移動" }).click();
      await expect(menu).toBeFocused();
      await menu.click();
      await page.getByRole("menuitem", { name: "右へ移動" }).click();
      await expect(menu).toBeFocused();
      await menu.click();
      await page.getByRole("menuitem", { name: "名前を変更" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "キャンセル" }).click();
      await expect(menu).toBeFocused();

      // 後片付け
      await menu.click();
      await page.getByRole("menuitem", { name: "削除" }).click();
      await page
        .getByRole("dialog", { name: `ロール「${roleName}」を削除してもよろしいですか？` })
        .getByRole("button", { name: "削除" })
        .click();
      await expect(page.getByRole("columnheader", { name: roleName })).toHaveCount(0);
    } finally {
      await deleteRoleByName(page, roleName);
    }
  });

  test("ID でデータを指定するエンドポイントを分け、他の利用者のデータの不一致から Finding を作成する", async ({
    page,
  }) => {
    const roleName = `分割ロール${Date.now()}`;
    await loginAsRole(page, "admin");
    await page.goto("/domains");
    await callApi(page, "POST", "/api/domains/1/authz/roles", { name: roleName });
    let findingId: string | undefined;
    try {
      await page.goto("/domains/1/authz");
      const own = await authzCellOf(page, roleName, /^POST \/api\/files(?!（)/);
      await own.click();
      const panel = page.getByRole("complementary", { name: roleName });
      const split = page.waitForResponse(
        (res) =>
          res.request().method() === "PUT" && res.url().endsWith("/api/authz/endpoints/5/split"),
      );
      await panel.getByRole("switch", { name: "ID でデータを指定する" }).click();
      expect((await split).ok()).toBe(true);
      await panel.getByRole("button", { name: "閉じる" }).click();

      // 自分のデータのセルから ↓ で他の利用者のデータの行へ移り、キーで不一致にする
      const ownRow = await authzCellOf(page, roleName, /^POST \/api\/files（自分のデータ）/);
      await expect(ownRow).toBeFocused();
      await page.keyboard.press("ArrowDown");
      const other = await authzCellOf(page, roleName, /^POST \/api\/files（他の利用者のデータ）/);
      await expect(other).toBeFocused();
      await page.keyboard.press("1");
      await page.keyboard.press("Shift+Digit2");
      await expect(other).toHaveAccessibleName(/期待と結果が異なる$/);
      await expect(ownRow).toHaveAccessibleName(/^期待\s*未設定\s*結果\s*未確認$/);

      await page.keyboard.press("Enter");
      const otherPanel = page.getByRole("complementary", {
        name: `${roleName}（他の利用者のデータ）`,
      });
      await otherPanel.getByRole("link", { name: "Findingを作成" }).click();
      await expect(page).toHaveURL(/\/findings\/add\?endpointId=5&roleId=\d+&target=OTHER/);
      await submitFindingAndExpectLocation(
        page,
        "{機能名}におけるアクセス制御の不備",
        `POST https://example.com/api/files［ロール: ${roleName}（他の利用者のデータ）］`,
      );
      findingId = page.url().match(/\/findings\/(\d+)$/)?.[1];

      // Finding が紐づいている間は分割を解除できない
      await page.goto("/domains/1/authz");
      await (await authzCellOf(page, roleName, /^POST \/api\/files（自分のデータ）/)).click();
      const ownPanel = page.getByRole("complementary", { name: roleName });
      await expect(ownPanel.getByRole("switch", { name: "ID でデータを指定する" })).toBeDisabled();
      await expect(ownPanel).toContainText(AUTHZ_SPLIT_LINKED);
    } finally {
      if (findingId) await callApi(page, "DELETE", `/api/findings/${findingId}`);
      await callApi(page, "PUT", "/api/authz/endpoints/5/split", { split: false });
      await deleteRoleByName(page, roleName);
    }
  });

  test("Finding の詳細から認可のセルと診断項目を紐づけ、セルに Finding が出る。セルを付けても診断項目は紐づかない", async ({
    page,
  }) => {
    const roleName = `紐づけロール${Date.now()}`;
    await loginAsRole(page, "admin");
    await page.goto("/domains");
    const role = await callApi<{ id: number }>(page, "POST", "/api/domains/1/authz/roles", {
      name: roleName,
    });
    const finding = await callApi<{ id: number }>(page, "POST", "/api/domains/1/findings", {
      title: `紐づけの確認${Date.now()}`,
    });
    const { items } = await callApi<{
      items: {
        id: number;
        perspective: { title: string };
        endpoint: { method: string; path: string };
      }[];
    }>(page, "GET", "/api/domains/1/test-items?pageSize=25");
    const testItem = items[0];
    // セルと同じエンドポイントの診断項目
    const cellTestItem = items.find(
      (item) => item.endpoint.method === "GET" && item.endpoint.path === "/api/users/{id}",
    );
    if (!testItem || !cellTestItem) throw new Error("ドメインに診断項目がありません");
    const endpointText = `${testItem.endpoint.method} ${testItem.endpoint.path}`;
    const cellTestItemName = `${cellTestItem.perspective.title} GET /api/users/{id}`;

    try {
      await page.goto(`/findings/${finding.id}`);
      await page.getByRole("button", { name: "紐づけを編集" }).click();
      const dialog = page.getByRole("dialog", { name: "紐づけを編集" });

      await dialog
        .getByRole("checkbox", { name: `${testItem.perspective.title} ${endpointText} を選択` })
        .check();
      const authzTable = dialog.getByRole("table", { name: "認可マトリクス" });
      await expect(authzTable).toBeHidden();
      await dialog.getByRole("tab", { name: "認可" }).click();
      await expect(dialog.getByRole("table", { name: "診断項目" })).toBeHidden();
      await authzTable
        .getByRole("checkbox", { name: `GET /api/users/{id}（自分のデータ） × ${roleName}` })
        .check();
      await expect(dialog.getByRole("list", { name: "変更の内容" })).toContainText(
        "紐づく認可のセル 1件",
      );
      await dialog.getByRole("tab", { name: "診断項目" }).click();
      await expect(
        dialog.getByRole("checkbox", { name: `${cellTestItemName} を選択` }),
      ).not.toBeChecked();
      await dialog.getByRole("button", { name: "適用" }).click();
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole("link", { name: `${cellTestItem.perspective.title} × GET /api/users/{id}` }),
      ).toHaveCount(0);

      // セルの後に診断項目を選んでも、診断項目とロールの無い発生箇所が付く
      await page.getByRole("button", { name: "紐づけを編集" }).click();
      await dialog.getByRole("checkbox", { name: `${cellTestItemName} を選択` }).check();
      await dialog.getByRole("button", { name: "適用" }).click();
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole("link", { name: `${cellTestItem.perspective.title} × GET /api/users/{id}` }),
      ).toBeVisible();
      const saved = await callApi<{ locations: { endpointId: number; role: unknown }[] }>(
        page,
        "GET",
        `/api/findings/${finding.id}`,
      );
      expect(saved.locations).toContainEqual(
        expect.objectContaining({ endpointId: 3, role: null }),
      );

      await expect(
        page.getByRole("link", { name: `${testItem.perspective.title} × ${endpointText}` }),
      ).toHaveAttribute("href", `/domains/1/tests?test=${testItem.id}`);
      await page
        .getByRole("link", { name: `GET https://example.com/api/users/{id} × ${roleName}` })
        .click();
      await expect(page).toHaveURL(new RegExp(`/domains/1/authz\\?endpoint=3&role=${role.id}$`));
      const cell = await cellOf(page, roleName);
      await expect(cell).toHaveAccessibleName(/Findingあり$/);
    } finally {
      await callApi(page, "DELETE", `/api/findings/${finding.id}`);
      await deleteRoleByName(page, roleName);
    }
  });

  test("Finding の作成画面で、ダイアログの欄の Enter では Finding を作成しない", async ({
    page,
  }) => {
    const title = `Enterの確認${Date.now()}`;
    await loginAsRole(page, "admin");
    await page.goto("/domains/1/findings/add");
    await page.getByRole("textbox", { name: "タイトル" }).fill(title);

    await page.getByRole("button", { name: "紐づけを編集" }).click();
    const links = page.getByRole("dialog", { name: "紐づけを編集" });
    await links.getByRole("tab", { name: "認可" }).click();
    await links
      .getByRole("table", { name: "認可マトリクス" })
      .getByRole("checkbox")
      .first()
      .press("Enter");
    await expect(links).toBeVisible();
    await links.getByRole("button", { name: "キャンセル" }).click();

    await page.getByRole("button", { name: "テンプレートから挿入" }).click();
    const picker = page.getByRole("dialog", { name: "テンプレートから挿入" });
    await picker.getByRole("searchbox", { name: "テンプレートを検索" }).fill("XSS");
    await picker.getByRole("searchbox", { name: "テンプレートを検索" }).press("Enter");
    await expect(picker).toBeVisible();
    await picker.getByRole("button", { name: "キャンセル" }).click();

    await expect(page).toHaveURL(/\/domains\/1\/findings\/add$/);
    const { items } = await callApi<{ items: { id: number }[] }>(
      page,
      "GET",
      `/api/domains/1/findings?title=${encodeURIComponent(title)}`,
    );
    expect(items).toEqual([]);
  });

  test("一般ユーザーにはロールの削除を出さない", async ({ page }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/domains");
    await page.getByRole("link", { name: "Example Corp WebApp" }).first().click();
    await openDomainTab(page, "認可");

    await page.getByRole("button", { name: "ロール「管理者」の操作" }).click();
    await expect(page.getByRole("menuitem", { name: "名前を変更" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "削除" })).toHaveCount(0);
  });
});
