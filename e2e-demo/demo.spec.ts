import { expect, type Page, test } from "@playwright/test";

// baseURL はデモの base（/Riskarm/）を含むので、パスは相対で書く

const ONE_PIXEL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function login(page: Page) {
  await page.goto("login");
  await page.getByLabel("ユーザー名").fill("admin");
  await page.getByLabel("パスワード").fill("Password123!");
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page).toHaveURL(/\/Riskarm\/domains$/);
}

/** ページの fetch で API を呼ぶ。リクエストは Service Worker の中のサーバーが受ける */
function callApi<T>(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(path, {
        method,
        headers: {
          Authorization: `Bearer ${localStorage.getItem("riskarm_token")}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
      return (text ? JSON.parse(text) : null) as T;
    },
    { method, path, body },
  );
}

test("ログイン画面にデモの帯とサンプルのユーザーを表示し、admin でログインできる", async ({
  page,
}) => {
  await page.goto("login");
  await expect(page.getByRole("region", { name: "デモ" })).toContainText("これはデモです");
  await expect(page.getByRole("region", { name: "サンプルのユーザー" })).toContainText(
    "Password123!",
  );
  await login(page);
  await expect(page.getByRole("region", { name: "デモ" })).toBeVisible();
});

test("作成したドメインと添付の画像とスキャンのファイルが、再読み込みの後も残る", async ({
  page,
}) => {
  await login(page);

  // 添付は multipart、スキャンのファイルは本文そのものを送る。どちらも Service Worker で Content-Length を付け直す
  const attachment = await page.evaluate(async (png) => {
    const form = new FormData();
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    form.append("file", new Blob([bytes], { type: "image/png" }), "evidence.png");
    const res = await fetch("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${localStorage.getItem("riskarm_token")}` },
      body: form,
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()) as { url: string };
  }, ONE_PIXEL_PNG);

  const name = `デモのドメイン ${Date.now()}`;
  const domain = await callApi<{ id: number }>(page, "POST", "/api/domains", {
    name,
    url: "https://demo.example.com",
    description: `![](${attachment.url})`,
  });
  const run = await callApi<{ id: number }>(page, "POST", `/api/domains/${domain.id}/scan-runs`, {
    tool: "nuclei",
    executedAt: "2026-10-01T10:00:00.000Z",
  });
  const uploaded = await page.evaluate(async (runId) => {
    const res = await fetch(`/api/scan-runs/${runId}/files?name=result.json`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${localStorage.getItem("riskarm_token")}`,
        "Content-Type": "application/json",
      },
      body: new TextEncoder().encode('{"ok":true}'),
    });
    return res.status;
  }, run.id);
  expect(uploaded).toBe(201);

  // Service Worker を止めてから読み込み直し、IndexedDB に保存した内容から DB を開き直させる
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.stopAllWorkers");
  await page.reload();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  // 深い URL を直接開いても画面を表示する
  await page.goto(`domains/${domain.id}`);
  await expect(page.getByRole("heading", { name })).toBeVisible();

  // 応答の画像の URL には署名が付き、<img> の読み込みも Service Worker が受ける
  const { description } = await callApi<{ description: string }>(
    page,
    "GET",
    `/api/domains/${domain.id}`,
  );
  const src = description.match(/\((\/api\/attachments\/[^)]+)\)/)?.[1];
  expect(src).toContain("sig=");
  const width = await page.evaluate(
    (url) =>
      new Promise<number>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth);
        img.onerror = () => reject(new Error(`画像を読み込めません: ${url}`));
        img.src = url;
      }),
    src as string,
  );
  expect(width).toBe(1);
});

test("初期化するとログイン画面に戻り、作成したデータが消える", async ({ page }) => {
  await login(page);
  const name = `初期化で消えるドメイン ${Date.now()}`;
  await callApi(page, "POST", "/api/domains", { name, url: "https://demo.example.com" });

  // 作成したトークンを表示している間は画面を離れる確認が有効になる。初期化ではこの確認を出さない
  await page.goto("account/api-tokens");
  await page.getByRole("textbox", { name: "名前", exact: true }).fill("cli");
  await page.getByRole("button", { name: "トークンを作成" }).click();
  await expect(page.getByText("APIトークン「cli」を作成しました")).toBeVisible();

  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  await page.getByRole("button", { name: "デモのデータを初期化" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "初期化", exact: true }).click();
  await expect(page).toHaveURL(/\/Riskarm\/login$/);
  expect(dialogs).toEqual([]);

  await login(page);
  await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  const list = await callApi<{ items: { name: string }[] }>(page, "GET", "/api/domains");
  expect(list.items.map((d) => d.name)).not.toContain(name);
});
