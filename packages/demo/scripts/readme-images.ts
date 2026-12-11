// README の画像を、build したデモ（packages/demo/dist）から作る。先に pnpm build:demo を実行する。
// 実行: pnpm --filter @riskarm/demo readme-images
import { access, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { preview } from "vite";

const OUT_DIR = resolve(import.meta.dirname, "../../../.github/assets");
const VIEWPORT = { width: 1440, height: 900 };
// README の表示幅で、高解像度の画面でもぼやけない倍率
const SCALE = 1.25;
// バナーは Finding の一覧の表までを写す
const BANNER = { path: "domains/1/findings", height: 660 };

type Created = { id: number; version: number };

/** 画面に表示する Finding。seed の Finding と合わせて、危険度と進捗がそろうようにする */
const FINDINGS = [
  {
    title: "検索結果のページにおける反射型クロスサイト・スクリプティング",
    severity: "中",
    feasibility: "高",
    endpointId: 2,
    parameter: "q",
    description: "検索語が、エスケープされずに検索結果のページに出力されます。",
    progress: 2,
  },
  {
    title: "利用者の情報の取得における認可制御の不備",
    severity: "高",
    feasibility: "高",
    endpointId: 3,
    parameter: "id",
    description: "ID を変えると、他の利用者の氏名とメールアドレスを取得できます。",
    progress: 1,
  },
  {
    title: "ファイルのアップロードにおける拡張子の検証の不備",
    severity: "中",
    feasibility: "中",
    endpointId: 5,
    parameter: "file",
    description: "HTML ファイルをアップロードでき、同じ origin で配信されます。",
    progress: 1,
  },
  {
    title: "ログインの試行回数の制限の不備",
    severity: "低",
    feasibility: "中",
    endpointId: 1,
    parameter: "password",
    description: "同じアカウントに対して、パスワードを何度でも試行できます。",
    progress: 0,
  },
];

async function callApi<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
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
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
      return (await res.json()) as T;
    },
    { method, path, body },
  );
}

async function addFindings(page: Page) {
  for (const finding of FINDINGS) {
    let { id, version } = await callApi<Created>(page, "POST", "/api/domains/1/findings", {
      title: finding.title,
      severity: finding.severity,
      feasibility: finding.feasibility,
      description: finding.description,
      locations: [{ endpointId: finding.endpointId, parameter: finding.parameter }],
    });
    if (finding.progress === 0) continue;
    ({ version } = await callApi<Created>(page, "PUT", `/api/findings/${id}/assign`, {
      assignedUserId: 1,
      version,
    }));
    for (let i = 0; i < finding.progress; i++) {
      ({ version } = await callApi<Created>(page, "PUT", `/api/findings/${id}/progress`, {
        action: "next",
        version,
      }));
    }
  }
}

/** README に載せる画面。ライトとダークの両方を撮る */
const SCREENS = {
  overview: "domains/1",
  finding: "findings/1",
  authz: "domains/1/authz",
  report: "domains/1/report",
};

async function main() {
  await access(resolve(import.meta.dirname, "../dist/index.html")).catch((error: unknown) => {
    throw new Error("デモの build がありません。先に pnpm build:demo を実行してください", {
      cause: error,
    });
  });
  const server = await preview({
    configFile: resolve(import.meta.dirname, "../vite.config.ts"),
    preview: { port: 4179, strictPort: true, host: "127.0.0.1" },
  });
  const base = `http://127.0.0.1:4179${process.env.DEMO_BASE ?? "/Riskarm/"}`;
  const browser = await chromium.launch().catch(async (error: unknown) => {
    await server.close();
    throw error;
  });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
    // 画像にはデモの帯を写さない
    await context.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = 'section[aria-label="デモ"] { display: none !important; }';
        document.head.append(style);
      });
    });
    const page = await context.newPage();
    await page.goto(`${base}login`);
    await page.getByLabel("ユーザー名").fill("admin");
    await page.getByLabel("パスワード").fill("Password123!");
    await page.getByRole("button", { name: "ログイン" }).click();
    await page.waitForURL(/\/domains$/);
    await addFindings(page);

    const open = async (path: string) => {
      await page.goto(base + path);
      await page.waitForLoadState("networkidle");
      // フォントと遅延して読み込む部品の表示を待つ
      await page.waitForTimeout(1000);
    };

    await mkdir(OUT_DIR, { recursive: true });
    const banner: Record<string, string> = {};
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((t) => localStorage.setItem("riskarm:theme", t), theme);
      for (const [name, path] of Object.entries(SCREENS)) {
        await open(path);
        await page.screenshot({ path: resolve(OUT_DIR, `${name}-${theme}.png`) });
      }
      await open(BANNER.path);
      const clip = { x: 0, y: 0, width: VIEWPORT.width, height: BANNER.height };
      banner[theme] =
        `data:image/png;base64,${(await page.screenshot({ clip })).toString("base64")}`;
    }

    // バナー: 同じ画面の左をライト、右をダークにして斜めに分ける
    await page.setContent(`
      <style>
        body { margin: 0; }
        .banner { position: relative; width: ${VIEWPORT.width}px; height: ${BANNER.height}px; }
        .banner img { position: absolute; inset: 0; width: 100%; height: 100%; }
        .dark { clip-path: polygon(60% 0, 100% 0, 100% 100%, 40% 100%); }
      </style>
      <div class="banner">
        <img src="${banner.light}">
        <img class="dark" src="${banner.dark}">
      </div>`);
    await page.locator(".banner").screenshot({ path: resolve(OUT_DIR, "banner.png") });
  } finally {
    await browser.close();
    await server.close();
  }
}

await main();
