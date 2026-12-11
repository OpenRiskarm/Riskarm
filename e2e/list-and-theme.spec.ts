import { expect, type Page, test } from "@playwright/test";
import { callApi, createDomain, loginAsRole } from "./helpers";

test.describe("テーマ", () => {
  test.use({ colorScheme: "light" });

  test("初回は OS の設定に合わせ、切り替えはリロード後も保たれる", async ({ page }) => {
    await loginAsRole(page, "engineer");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");

    await page.getByRole("button", { name: "ダークモードに切り替え" }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.getByRole("button", { name: "ライトモードに切り替え" }).click();
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "light");
  });

  test("サイドバーのユーザー名から、パスワードのタブを開いた個人設定の画面に移る", async ({
    page,
  }) => {
    await loginAsRole(page, "engineer");

    await page.getByRole("link", { name: "engineer", exact: true }).click();
    await expect(page).toHaveURL(/\/account\/password$/);
    await expect(page.getByRole("heading", { name: "個人設定", level: 1 })).toBeVisible();
    await expect(page.getByLabel("現在のパスワード")).toBeVisible();
  });
});

test.describe("一覧のページングとソート", () => {
  test("件数・ページ・ソートを URL に持ち、件数は次に開いたときも使う", async ({ page }) => {
    await loginAsRole(page, "engineer");
    // seed の診断観点は 26 件以上あるので、25 件ずつなら 2 ページ以上になる
    await page.goto("/perspectives");
    const table = page.getByRole("table");
    const summary = page.getByRole("group", { name: "件数" });
    const paging = page.getByRole("navigation", { name: "ページ送り" });
    const firstTitle = () => table.getByRole("row").nth(1).getByRole("link").first();

    await summary.getByRole("combobox", { name: "表示件数" }).selectOption("25");
    await expect(page).toHaveURL(/[?&]pageSize=25/);
    await expect(summary).toContainText(/1–25件 \/ \d+件/);

    await paging.getByRole("button", { name: "次のページ" }).click();
    await expect(page).toHaveURL(/[?&]page=2/);
    await expect(summary).toContainText(/26–\d+件/);
    await expect(paging).toContainText(/2 \/ \d+/);

    // ソートを変えると 1 ページ目に戻る
    const titleHeader = page.getByRole("columnheader", { name: "タイトル" });
    await titleHeader.getByRole("button").click();
    // 既定の向き（asc）は URL に書かない
    await expect(page).toHaveURL(/[?&]sort=title(&|$)/);
    await expect(page).not.toHaveURL(/[?&]order=/);
    await expect(page).not.toHaveURL(/[?&]page=/);
    // 前の結果を表示したまま取得するので、取得が終わってから読む
    await expect(table).not.toHaveAttribute("aria-busy", "true");
    const ascFirst = await firstTitle().innerText();
    await titleHeader.getByRole("button").click();
    await expect(page).toHaveURL(/[?&]order=desc/);
    await expect(firstTitle()).not.toHaveText(ascFirst);
    await expect(table).not.toHaveAttribute("aria-busy", "true");
    const descFirst = await firstTitle().innerText();

    await page.reload();
    await expect(titleHeader).toHaveAttribute("aria-sort", "descending");
    await expect(firstTitle()).toHaveText(descFirst);
    await expect(summary.getByRole("combobox", { name: "表示件数" })).toHaveValue("25");

    // URL に件数が無くても、前回選んだ件数を使う
    await page.goto("/perspectives");
    await expect(summary).toContainText(/1–25件/);
  });
});

test.describe("一覧の高さ", () => {
  /** 文書が画面より高くないこと（ページ全体がスクロールしないこと）と、表の中がスクロールすることを確かめる */
  async function expectOnlyTableScrolls(page: Page) {
    const scroller = page.locator("[data-table-scroll]");
    await expect(scroller.locator("tbody tr").nth(25)).toBeAttached();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight))
      .toBe(0);
    expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
  }

  test("ドメインのタブの一覧と認可マトリクスでは、ページ全体はスクロールせず表の中だけがスクロールする", async ({
    page,
  }) => {
    await loginAsRole(page, "admin");
    await page.goto("/domains");
    const domain = await createDomain(page, "一覧の高さ");
    const endpointIds: number[] = [];
    for (let i = 0; i < 30; i++) {
      const endpoint = await callApi<{ id: number }>(
        page,
        "POST",
        `/api/domains/${domain.id}/endpoints`,
        { method: "GET", path: `/api/items/${String(i).padStart(2, "0")}` },
      );
      endpointIds.push(endpoint.id);
    }
    const role = await callApi<{ id: number }>(
      page,
      "POST",
      `/api/domains/${domain.id}/authz/roles`,
      { name: "閲覧者" },
    );
    // 下の行のセルに Finding を紐づける。セルの中の読み上げ用の文（sr-only）で文書の高さが伸びないこと
    await callApi(page, "POST", `/api/domains/${domain.id}/findings`, {
      title: "下の行の認可の不備",
      severity: "中",
      feasibility: "中",
      locations: [{ endpointId: endpointIds[29], parameter: "", roleId: role.id }],
      reproductionSteps: ["Step 1"],
      references: [],
    });

    await page.goto(`/domains/${domain.id}/endpoints`);
    await expectOnlyTableScrolls(page);

    await page.goto(`/domains/${domain.id}/authz`);
    await expect(page.getByRole("gridcell", { name: /Findingあり$/ })).toBeAttached();
    await expectOnlyTableScrolls(page);
  });
});

test.describe("一覧の固定した見出し", () => {
  // 表が縦にスクロールする高さにし、1px の線を数ピクセルで描いて比べる
  test.use({ viewport: { width: 1920, height: 600 }, deviceScaleFactor: 2 });

  // 当たり判定（elementFromPoint）では thead が全体を覆うので、描かれた画素で比べる
  test("スクロールしても見出しと検索欄の罫線が残り、行が透けない", async ({ page }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/perspectives?pageSize=100");
    const scroller = page.locator("[data-table-scroll]");
    const table = page.getByRole("table");
    await expect(scroller.locator("tbody tr").nth(30)).toBeVisible();
    await expect(table).not.toHaveAttribute("aria-busy", "true");
    // ホバーの背景を比べる範囲に入れない
    await page.mouse.move(0, 0);

    const header = scroller.locator("thead");
    const box = await header.boundingBox();
    if (!box) throw new Error("見出しが表示されていません");
    const captureHeader = () => page.screenshot({ clip: box, animations: "disabled" });
    const atTop = await captureHeader();

    const scrollTops = await scroller.evaluate((element) => {
      const max = element.scrollHeight - element.clientHeight;
      return [1, 37, 150, Math.floor(max / 2), max];
    });
    const changedAt: number[] = [];
    for (const scrollTop of scrollTops) {
      await scroller.evaluate((element, top) => {
        element.scrollTop = top;
      }, scrollTop);
      if (!(await captureHeader()).equals(atTop)) changedAt.push(scrollTop);
    }
    expect(changedAt).toEqual([]);
  });
});

test.describe("一覧の行とタイトル", () => {
  test("行の余白を押すと一覧の横にパネルを開き、タイトルを押すと詳細ページへ移る", async ({
    page,
  }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/findings");
    const seeded = page.getByRole("row").filter({ hasText: "SQLインジェクション脆弱性" });
    const title = seeded.getByRole("link", { name: "SQLインジェクション脆弱性" });
    await expect(title).toBeVisible();

    // 選択欄のセルの余白は選択を切り替え、パネルを開かない
    const checkbox = seeded.getByRole("checkbox", { name: "SQLインジェクション脆弱性 を選択" });
    await seeded
      .getByRole("cell")
      .first()
      .click({ position: { x: 2, y: 2 } });
    await expect(checkbox).toBeChecked();
    await expect(page).not.toHaveURL(/finding=/);
    await page.keyboard.press("Escape");
    await expect(checkbox).not.toBeChecked();

    await seeded.getByRole("cell", { name: "engineer", exact: true }).click();
    await expect(page).toHaveURL(/\/findings\?(.*&)?finding=\d+/);
    await expect(
      page.getByRole("complementary", { name: "SQLインジェクション脆弱性" }),
    ).toBeVisible();
    await expect(title).toBeFocused();

    await title.click();
    await expect(page).toHaveURL(/\/findings\/\d+$/);
    await expect(
      page.getByRole("heading", { name: "SQLインジェクション脆弱性", level: 1 }),
    ).toBeVisible();
  });
});

test.describe("ドメインのインポート", () => {
  test("登録済みと重複する行は既定で選ばず、エラーの行を除いて登録できる", async ({ page }) => {
    await loginAsRole(page, "admin");
    await page.goto("/domains/bulk-add");

    const id = Date.now();
    const newName = `部分登録ドメイン_${id}`;
    const errorUrl = `https://error-${id}.example.com`;
    await page
      .getByLabel("貼り付け")
      .fill(
        [
          "name,url,description",
          `${newName},https://partial-${id}.example.com,新規`,
          "Example Corp WebApp,https://example.com,既存と重複",
          `,${errorUrl},名前が空`,
        ].join("\n"),
      );
    await page.getByRole("button", { name: "読み込む" }).click();

    const preview = page.getByRole("table", { name: "インポートのプレビュー" });
    await expect(page.getByRole("radio", { name: /新規\s*1/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /重複\s*1/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /エラー\s*1/ })).toBeVisible();
    await expect(preview.getByText("登録済みと重複")).toBeVisible();
    await expect(preview.getByText("ドメイン名を入力してください")).toBeVisible();
    await expect(preview.getByRole("checkbox", { name: `1件目 ${newName}` })).toBeChecked();
    await expect(
      preview.getByRole("checkbox", { name: "2件目 Example Corp WebApp" }),
    ).not.toBeChecked();

    await page.getByRole("button", { name: "1件を登録" }).click();
    const result = page.getByRole("region", { name: "インポートの結果" });
    await expect(result).toContainText(/登録\s*1件/);
    await expect(result).toContainText(/選択外\s*2件/);

    await page.getByRole("link", { name: "ドメインへ" }).click();
    await expect(page.getByRole("cell", { name: newName, exact: true })).toBeVisible();
    await expect(page.getByText(errorUrl)).toHaveCount(0);
  });
});

test.describe("候補を出す検索欄", () => {
  test("候補を選ぶと id で、入力して Enter で確定すると名前の部分一致で検索し、Esc は開いたパネルを閉じない", async ({
    page,
  }) => {
    await loginAsRole(page, "engineer");
    await page.goto("/findings");
    // seed の Finding 1 件の担当者は engineer
    const seeded = page.getByRole("row").filter({ hasText: "SQLインジェクション脆弱性" });
    await expect(seeded).toBeVisible();
    await seeded.getByRole("cell", { name: "engineer", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "SQLインジェクション脆弱性" });
    await expect(panel).toBeVisible();

    const assignee = page.getByRole("button", { name: /^担当者で検索/ });
    const search = page.getByRole("combobox", { name: "検索", exact: true });

    await assignee.click();
    await search.fill("reviewer");
    await page.getByRole("option", { name: "reviewer", exact: true }).click();
    await expect(page).toHaveURL(/[?&]assigneeId=3(&|$)/);
    await expect(seeded).toHaveCount(0);

    await assignee.click();
    await search.fill("engin");
    await search.press("Enter");
    await expect(page).toHaveURL(/[?&]assignee=engin(&|$)/);
    await expect(page).not.toHaveURL(/assigneeId=/);
    await expect(seeded).toBeVisible();

    await assignee.click();
    await search.press("Escape");
    await expect(search).toHaveCount(0);
    await expect(panel).toBeVisible();
  });
});
