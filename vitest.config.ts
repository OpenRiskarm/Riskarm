import { defineConfig } from "vitest/config";
import { demoAliases } from "./packages/demo/vite.sw.config.ts";

export default defineConfig({
  test: {
    globals: true,
    projects: [
      {
        test: {
          name: "shared",
          root: "packages/shared",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "server",
          root: "packages/server",
          environment: "node",
          include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "cli",
          root: "packages/cli",
          environment: "node",
          // 同期のテストは git を何度も起動する。全体を並行して実行すると既定の 5 秒を超えることがある
          testTimeout: 30000,
          include: ["src/**/*.test.ts"],
        },
      },
      {
        // Service Worker の build と同じ shim を通す
        resolve: { alias: demoAliases },
        test: {
          name: "demo",
          root: "packages/demo",
          environment: "node",
          // scrypt を JS で計算するテストがある
          testTimeout: 30000,
          include: ["src/**/*.test.ts"],
        },
      },
      {
        // 注意: ここはインライン定義なので packages/client/vite.config.ts は読まれない。
        // クライアント側に alias や必須プラグインを追加するときはここにも反映すること。
        test: {
          name: "client",
          root: "packages/client",
          environment: "jsdom",
          // 既定では CSS が空文字に置き換わるので、トークンの検査で読む index.css だけは中身を残す
          css: { include: [/src\/index\.css/] },
          setupFiles: ["./src/test/setup.ts"],
          // nuqs を外部モジュールのまま読むと react-router が別インスタンスになり、Router の文脈が見えない
          server: { deps: { inline: ["nuqs"] } },
          testTimeout: 30000,
          include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["packages/*/src/**/*.ts", "packages/*/src/**/*.tsx", "packages/*/scripts/**/*.ts"],
      exclude: [
        "**/*.test.ts",
        "**/*.test.tsx",
        "packages/client/src/main.tsx",
        "packages/*/src/test/**",
      ],
    },
  },
});
