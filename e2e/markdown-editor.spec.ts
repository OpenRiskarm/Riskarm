import { expect, type Locator, type Page, test } from "@playwright/test";
import { loginAsRole, openDomainTab, openFirstDomain } from "./helpers";

async function openFindingAddPage(page: Page) {
  await loginAsRole(page, "engineer");
  await openFirstDomain(page);
  await openDomainTab(page, "Finding");
  await page.getByRole("link", { name: "Findingを作成" }).click();
  await expect(page).toHaveURL(/.*\/domains\/\d+\/findings\/add/);
}

/** ブラウザ内で指定サイズの PNG を作り、貼り付け／ドロップのイベントとして流す */
async function dispatchImages(
  target: Locator,
  type: "paste" | "drop",
  images: { name: string; width: number; height: number }[],
) {
  await target.evaluate(
    async (element, { type, images }) => {
      const transfer = new DataTransfer();
      for (const { name, width, height } of images) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("no 2d context");
        context.fillStyle = "#2563eb";
        context.fillRect(0, 0, width, height);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png"),
        );
        if (!blob) throw new Error("toBlob failed");
        transfer.items.add(new File([blob], name, { type: "image/png" }));
      }
      const event =
        type === "paste"
          ? new ClipboardEvent("paste", {
              clipboardData: transfer,
              bubbles: true,
              cancelable: true,
            })
          : new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true });
      element.dispatchEvent(event);
    },
    { type, images },
  );
}

test.describe("Markdown エディタ", () => {
  test("スクリーンショットを貼り付けて切り抜き、カーソル位置に挿入してプレビューで表示する", async ({
    page,
  }) => {
    await openFindingAddPage(page);
    const editor = page.getByRole("group", { name: "説明", exact: true });
    const textbox = editor.getByRole("textbox", { name: "説明", exact: true });

    await textbox.fill("前の段落\n後の段落");
    await textbox.press("Control+Home");
    await textbox.press("End");
    await dispatchImages(textbox, "paste", [{ name: "screenshot.png", width: 400, height: 200 }]);

    const dialog = page.getByRole("dialog", { name: "画像の切り抜き" });
    await expect(dialog).toBeVisible();
    const cropButton = dialog.getByRole("button", { name: "切り抜いて挿入" });

    // 開いた時点では画像全体が選択されている。右下の角を中央まで寄せて範囲を狭める
    const image = dialog.getByRole("img", { name: "切り抜き対象の画像" });
    const box = await image.boundingBox();
    if (!box) throw new Error("image not rendered");
    await page.mouse.move(box.x + box.width - 1, box.y + box.height - 1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await dialog.getByLabel("キャプション").fill("ログイン画面");
    await cropButton.click();
    await expect(dialog).toBeHidden();

    await expect(textbox).toContainText(
      /前の段落!\[ログイン画面\]\(\/api\/attachments\/[^)]+\)後の段落/,
    );

    await editor.getByRole("radio", { name: "プレビュー" }).click();
    const preview = editor.getByRole("region", { name: "プレビュー表示" });
    // キャプションは画像の下に表示し、figure の名前になる
    const img = preview.getByRole("figure", { name: "ログイン画面" }).locator("img");
    await expect(img).toBeVisible();
    // 署名付き URL で実際に読み込めていること。切り抜きで元の 400x200 より小さくなる
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
    expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeLessThan(400);
  });

  // 共通の言語に無い言語はビルドの別のチャンクから読み込む。ビルドで中身が消えていないことを確かめる
  test("共通の言語に無い言語のコードブロックも色付けして表示する", async ({ page }) => {
    await openFindingAddPage(page);
    const editor = page.getByRole("group", { name: "説明", exact: true });
    await editor
      .getByRole("textbox", { name: "説明", exact: true })
      .fill("```nginx\nserver { listen 80; }\n```");

    await editor.getByRole("radio", { name: "プレビュー" }).click();
    const preview = editor.getByRole("region", { name: "プレビュー表示" });
    await expect(preview.locator(".hljs-attribute", { hasText: "listen" })).toBeVisible();
  });

  test("複数画像のドロップ、スニペット挿入、穴埋めの記号の警告", async ({ page }) => {
    await openFindingAddPage(page);
    const editor = page.getByRole("group", { name: "説明", exact: true });
    const textbox = editor.getByRole("textbox", { name: "説明", exact: true });

    await dispatchImages(textbox, "drop", [
      { name: "a.png", width: 10, height: 10 },
      { name: "b.png", width: 10, height: 10 },
    ]);
    await expect(textbox).toContainText(
      /!\[\]\(\/api\/attachments\/.+\)!\[\]\(\/api\/attachments\/.+\)/,
    );
    await expect(page.getByRole("dialog")).toBeHidden();

    await textbox.press("Control+End");
    await editor.getByRole("button", { name: "スニペットを挿入" }).click();
    const menu = page.getByRole("menu", { name: "スニペット" });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "HTTP リクエスト" }).click();
    await expect(menu).toBeHidden();
    await expect(textbox).toContainText("POST /path HTTP/1.1");

    await textbox.press("Control+End");
    await textbox.pressSequentially("\n!!TODO!!");
    const issues = editor.getByRole("button", { name: /確認事項 1 件/ });
    await expect(issues).toBeVisible();
    await issues.click();
    await expect(page.locator(".cm-panel-lint")).toContainText("テンプレートの穴埋めの記号");
  });

  test("書きかけの内容はリロード後に復元でき、再現手順を並べ替えられる", async ({ page }) => {
    await openFindingAddPage(page);
    await page.getByLabel("タイトル", { exact: true }).fill("下書きの指摘");
    await page.getByRole("textbox", { name: "再現手順 1" }).fill("最初の手順");
    await page.getByRole("button", { name: "再現手順 1 の直後に手順を追加" }).click();
    await page.getByRole("textbox", { name: "再現手順 2" }).fill("次の手順");
    await page.getByRole("button", { name: "再現手順 2 を上へ移動" }).click();
    await expect(page.getByRole("textbox", { name: "再現手順 1" })).toHaveText("次の手順");
    await expect(page.getByText(/下書き保存済み/)).toBeVisible();

    await page.reload();
    const banner = page.getByRole("region", { name: "未保存の下書き" });
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "復元" }).click();

    await expect(page.getByLabel("タイトル", { exact: true })).toHaveValue("下書きの指摘");
    await expect(page.getByRole("textbox", { name: "再現手順 1" })).toHaveText("次の手順");
    await expect(page.getByRole("textbox", { name: "再現手順 2" })).toHaveText("最初の手順");

    // 登録に成功したら下書きは消え、再訪しても復元を促さない
    await page.getByRole("button", { name: "Findingを作成" }).click();
    await page.waitForURL(/.*\/findings\/\d+$/);
    await page.goBack();
    await expect(page.getByLabel("タイトル", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "未保存の下書き" })).toBeHidden();
  });
});
