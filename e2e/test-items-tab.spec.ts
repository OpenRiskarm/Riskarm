import { expect, test } from "@playwright/test";
import { callApi, createDomain, loginAsRole, openDomainTab } from "./helpers";

test.describe("診断項目のタブ", () => {
  test("追加した項目を表で編集し、担当をまとめて設定して、行の余白でパネル、診断観点で詳細ページを開く", async ({
    page,
  }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/domains");
    await page.getByRole("link", { name: "Example Corp WebApp" }).first().click();
    await openDomainTab(page, "診断項目");

    // 前回の実行で作った項目と重ならないよう、診断観点は毎回新しく作る
    const title = `e2e 診断観点 ${Date.now()}`;
    await page.getByRole("button", { name: "診断項目を作成", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "診断項目の作成" });
    await expect(dialog.getByRole("searchbox", { name: "エンドポイントを検索" })).toBeFocused();
    await dialog.getByRole("textbox", { name: "新しい診断観点" }).fill(title);
    await dialog.getByRole("button", { name: "診断観点を作成" }).click();
    await expect(dialog.getByRole("checkbox", { name: new RegExp(`^${title}`) })).toBeChecked();
    await dialog.getByRole("checkbox", { name: "すべてのエンドポイント" }).check();

    const expanded = page.waitForResponse((res) => res.url().endsWith("/test-items/expand"));
    await dialog.getByRole("button", { name: /^\d+件を作成$/ }).click();
    expect((await expanded).ok()).toBe(true);
    await expect(dialog.getByText(/^\d+件を作成しました。$/)).toBeVisible();
    await dialog.getByRole("button", { name: "閉じる" }).click();

    await page.getByRole("combobox", { name: "診断観点で検索" }).selectOption({ label: title });
    const table = page.getByRole("table", { name: "診断項目一覧" });
    const firstResult = table.getByRole("combobox", { name: /の結果$/ }).first();
    await expect(firstResult).toHaveValue("UNDETERMINED");

    const saved = page.waitForResponse(
      (res) => res.request().method() === "PATCH" && /\/api\/test-items\/\d+$/.test(res.url()),
    );
    await firstResult.selectOption("SUSPICIOUS");
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await expect(table.getByRole("combobox", { name: /の結果$/ }).first()).toHaveValue(
      "SUSPICIOUS",
    );

    await table.getByRole("checkbox", { name: "このページをすべて選択" }).check();
    const bar = page.getByRole("group", { name: "選択した行の一括変更" });
    await bar.getByRole("button", { name: "担当者を変更" }).click();
    await page.getByRole("menuitem", { name: "engineer" }).click();
    await expect(page.getByText(/^\d+件の担当者を「engineer」にしました$/)).toBeVisible();
    // 変えたら選択を解除し、操作は押せないまま残す
    await expect(bar.getByText(/件を選択中$/)).toBeHidden();
    await expect(bar.getByRole("button", { name: "担当者を変更" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    const firstAssignee = table.getByRole("combobox", { name: /の担当者$/ }).first();
    await expect(firstAssignee).toHaveValue(/\d+/);
    // 作ったばかりの項目は未割当なので、元に戻すと未割当になる
    await page.getByRole("button", { name: "元に戻す" }).click();
    await expect(page.getByText(/^\d+件を元に戻しました$/)).toBeVisible();
    await expect(firstAssignee).toHaveValue("none");

    // 閉じた選択欄を矢印キーで変えても、保存は Enter の1回だけ
    const patches: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "PATCH") patches.push(req.url());
    });
    const resultSelect = table.getByRole("combobox", { name: /の結果$/ }).first();
    await resultSelect.focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(resultSelect).toHaveValue("UNDETERMINED");
    const committed = page.waitForResponse((res) => res.request().method() === "PATCH");
    await page.keyboard.press("Enter");
    expect((await committed).ok()).toBe(true);
    expect(patches).toHaveLength(1);

    // 行の余白を押すとパネルを開き、診断観点のリンクは詳細ページへ移る
    const firstRow = table.getByRole("row").filter({ hasText: title }).first();
    await firstRow.getByRole("cell").last().click();
    await expect(page).toHaveURL(/\?(.*&)?test=\d+/);
    await expect(page.getByRole("complementary", { name: title })).toBeVisible();
    await firstRow.getByRole("link", { name: title, exact: true }).click();
    await expect(page).toHaveURL(/\/domains\/\d+\/tests\/\d+$/);
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  });

  test("ドメイン固有の診断観点は、作成したドメインだけで使える", async ({ page }) => {
    await loginAsRole(page, "engineer");
    const createScopedDomain = async (name: string) => {
      const domain = await createDomain(page, name, "https://scope.example.com");
      await callApi(page, "POST", `/api/domains/${domain.id}/endpoints`, {
        method: "GET",
        path: "/scope",
      });
      return domain.id;
    };
    const own = await createScopedDomain("スコープの検証");
    const other = await createScopedDomain("スコープの検証（別）");
    const title = `e2e ドメイン固有 ${Date.now()}`;
    const openDialog = async (domainId: number) => {
      await page.goto(`/domains/${domainId}/tests`);
      await page.getByRole("button", { name: "診断項目を作成", exact: true }).click();
      return page.getByRole("dialog", { name: "診断項目の作成" });
    };

    const dialog = await openDialog(own);
    await dialog.getByRole("textbox", { name: "新しい診断観点" }).fill(title);
    // スコープの既定はこのドメイン
    await expect(dialog.getByRole("radio", { name: "このドメイン" })).toBeChecked();
    await dialog.getByRole("button", { name: "診断観点を作成" }).click();
    await expect(dialog.getByRole("checkbox", { name: new RegExp(`^${title}`) })).toBeChecked();

    const otherDialog = await openDialog(other);
    await otherDialog.getByRole("searchbox", { name: "診断観点を検索" }).fill(title);
    await expect(otherDialog.getByText(/一致する診断観点はありません。/)).toBeVisible();
    await expect(otherDialog.getByRole("checkbox", { name: new RegExp(`^${title}`) })).toHaveCount(
      0,
    );
  });

  test("ドメインの属性に該当しない区分の分類から選んで作成できる", async ({ page }) => {
    await loginAsRole(page, "engineer");
    const { id: domainId } = await createDomain(
      page,
      "属性の検証",
      "https://attributes.example.com",
    );
    await callApi(page, "POST", `/api/domains/${domainId}/endpoints`, {
      method: "GET",
      path: "/files",
    });

    await page.goto(`/domains/${domainId}/edit`);
    await page.getByRole("button", { name: "属性", exact: true }).click();
    await page.getByRole("option", { name: "XML", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "ドメインを保存" }).click();
    await expect(page).toHaveURL(new RegExp(`/domains/${domainId}$`));
    await openDomainTab(page, "診断項目");

    await page.getByRole("button", { name: "診断項目を作成", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "診断項目の作成" });
    const matched = dialog.getByRole("group", { name: "該当する分類" });
    await matched.getByRole("button", { name: /^データ構造の解釈 \d/ }).click();
    await expect(dialog.getByRole("checkbox", { name: /^XML 外部実体参照（XXE）/ })).toBeVisible();
    const target = dialog.getByRole("checkbox", { name: /^クラウドストレージの公開設定/ });
    await expect(target).toBeHidden();
    await dialog
      .getByRole("group", { name: "ドメインの属性に該当しない分類" })
      .getByRole("button", { name: /^設定と公開範囲 ?（ドメインの属性に該当しない） \d/ })
      .click();
    await target.check();
    await dialog.getByRole("checkbox", { name: "すべてのエンドポイント" }).check();

    const expanded = page.waitForResponse((res) => res.url().endsWith("/test-items/expand"));
    await dialog.getByRole("button", { name: "1件を作成" }).click();
    expect((await expanded).ok()).toBe(true);
    await expect(dialog.getByText("1件を作成しました。")).toBeVisible();
  });
});
