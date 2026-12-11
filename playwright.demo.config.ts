import { defineConfig, devices } from "@playwright/test";

// デモ(packages/demo)を build した結果を vite preview で配信して確かめる。先に pnpm build:demo を実行する
const port = Number(process.env.E2E_DEMO_PORT ?? 4173);

export default defineConfig({
  testDir: "./e2e-demo",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  timeout: 60000,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report-demo" }]],
  use: {
    baseURL: `http://127.0.0.1:${port}/Riskarm/`,
    trace: "on-first-retry",
    headless: true,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } },
    },
  ],
  webServer: {
    command: `pnpm --filter @riskarm/demo preview --port ${port} --strictPort --host 127.0.0.1`,
    port,
    reuseExistingServer: false,
    timeout: 60000,
  },
});
