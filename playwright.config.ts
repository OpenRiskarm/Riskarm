import { defineConfig, devices } from "@playwright/test";

// E2E_BASE_URL が設定されていれば、その URL のデプロイ済みの環境に対して流す。
// 未設定ならローカルの wrangler dev を起動する。
const remoteBaseUrl = process.env.E2E_BASE_URL;
// 8787 を別のプロセスが使っているときは E2E_PORT で変える
const localPort = Number(process.env.E2E_PORT ?? 8787);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  timeout: remoteBaseUrl ? 60000 : 30000,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: remoteBaseUrl ?? `http://127.0.0.1:${localPort}`,
    trace: "on-first-retry",
    headless: true,
  },
  projects: [
    {
      name: "chromium",
      // 対象の画面の大きさ（FHD）
      use: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } },
    },
  ],
  webServer: remoteBaseUrl
    ? undefined
    : {
        // サーバーPDFはローカルの Chromium が APP_BASE_URL の画面を開くので、起動したポートを渡す
        command: `pnpm --filter @riskarm/server exec wrangler dev --port ${localPort} --var APP_BASE_URL:http://127.0.0.1:${localPort}`,
        port: localPort,
        reuseExistingServer: false,
        timeout: 60000,
      },
});
