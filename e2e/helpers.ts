import { expect, type Page } from "@playwright/test";
// 型だけを使うので実行時には読み込まれない（ルートは @riskarm/shared に依存しない）
import type { DomainResponse } from "../packages/shared/src";

export async function disablePrintDialog(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __printCalled: boolean }).__printCalled = false;
    window.print = () => {
      (window as unknown as { __printCalled: boolean }).__printCalled = true;
    };
  });
}

/** E2E_BASE_URL でデプロイ済みの環境に対して流すときは true */
export const isRemote = Boolean(process.env.E2E_BASE_URL);

/** 公開環境に既知のパスワードを置かないよう、リモートでは E2E_PASSWORD を使う */
export function remotePassword(): string {
  const password = process.env.E2E_PASSWORD;
  if (!password) {
    throw new Error(
      "E2E_BASE_URL を設定したときは、seed のユーザーのパスワードを E2E_PASSWORD に設定してください",
    );
  }
  return password;
}

/** packages/server/scripts/seed.ts がローカルで作るユーザーのパスワード */
const LOCAL_PASSWORDS = {
  admin: "Password123!",
  engineer: "Password123!",
  reviewer: "Password123!",
} as const;

export type SeedRole = keyof typeof LOCAL_PASSWORDS;

/** seed のユーザーでログインする。リモートの seed ユーザーは公開環境向けに E2E_PASSWORD で作られている */
export async function loginAsRole(page: Page, role: SeedRole) {
  await disablePrintDialog(page);
  await page.goto("/login");
  await page.getByLabel("ユーザー名").fill(role);
  await page.getByLabel("パスワード").fill(isRemote ? remotePassword() : LOCAL_PASSWORDS[role]);
  await page.getByRole("button", { name: "ログイン" }).click();
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 10000 });
}

export async function logout(page: Page) {
  await page.getByRole("button", { name: "ログアウト" }).click();
  await page.waitForURL(/.*\/login/, { timeout: 10000 });
}

const DOMAIN_TAB_PATHS = {
  概要: "",
  Finding: "/findings",
  診断項目: "/tests",
  認可: "/authz",
  アカウント: "/credentials",
  エンドポイント: "/endpoints",
  遷移フロー: "/flows",
  スキャン: "/scans",
  更新履歴: "/history",
} as const;

/** ドメインの一覧から、先頭の行のドメインの詳細を開く */
export async function openFirstDomain(page: Page) {
  await page
    .getByRole("table", { name: "ドメイン一覧" })
    .getByRole("row")
    .nth(1)
    .getByRole("link")
    .first()
    .click();
  await expect(page).toHaveURL(/\/domains\/\d+$/);
}

/** ドメイン詳細のタブを開き、そのタブの URL に移ったことを確かめる */
export async function openDomainTab(page: Page, name: keyof typeof DOMAIN_TAB_PATHS) {
  await page
    .getByRole("navigation", { name: "ドメイン詳細のタブ" })
    .getByRole("link", { name, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/domains/\\d+${DOMAIN_TAB_PATHS[name]}(\\?|$)`));
}

/** ログイン中のユーザーのトークンで API を呼ぶ。画面の操作の前提を作るときに使う */
export async function callApi<T>(page: Page, method: string, path: string, body?: unknown) {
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

/** ほかのテストと混ざらないよう、専用のドメインを API で作る。名前の末尾に時刻を付ける */
export async function createDomain(page: Page, name: string, url?: string) {
  return callApi<DomainResponse>(page, "POST", "/api/domains", {
    name: `${name} ${Date.now()}`,
    url,
  });
}

/** 認可マトリクスの、ロールの列とエンドポイントの行が交わるセル */
export async function authzCellOf(page: Page, roleName: string, endpointRow: RegExp) {
  // 表は取得後に描画されるので、列の位置を読む前に見出しを待つ
  await expect(page.getByRole("columnheader", { name: roleName, exact: true })).toBeVisible();
  const headers = page.getByRole("grid").getByRole("columnheader");
  const names = await headers.allInnerTexts();
  // 先頭の列はエンドポイント
  const col = names.findIndex((name) => name.trim() === roleName) - 1;
  if (col < 0) throw new Error(`ロール「${roleName}」の列が見つかりません: ${names.join(", ")}`);
  return page.getByRole("row", { name: endpointRow }).getByRole("gridcell").nth(col);
}

/** Finding の作成画面で登録し、詳細画面に発生箇所が出ることを確かめる */
export async function submitFindingAndExpectLocation(page: Page, title: string, location: string) {
  await expect(page.getByRole("textbox", { name: "タイトル", exact: true })).toHaveValue(title);
  await page.getByRole("button", { name: "Findingを作成" }).click();
  await expect(page).toHaveURL(/\/findings\/\d+$/);
  await expect(page.getByRole("listitem").filter({ hasText: location })).toHaveText(location);
}
