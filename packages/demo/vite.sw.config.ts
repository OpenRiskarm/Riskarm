import { resolve } from "node:path";
import { defineConfig } from "vite";

export const demoAliases = {
  "node:crypto": resolve(import.meta.dirname, "src/shims/node-crypto.ts"),
  "node:util": resolve(import.meta.dirname, "src/shims/node-util.ts"),
  "@cloudflare/playwright": resolve(import.meta.dirname, "src/shims/empty.ts"),
};

// Service Worker は classic script として1つのファイルにする。
// Chromium は一時的なプロファイル（シークレットウィンドウなど）で、約 6MB を超える Service Worker を登録できない。
// デモの e2e は一時的なプロファイルで実行するので、超えると失敗する
export default defineConfig({
  resolve: { alias: demoAliases },
  build: {
    outDir: resolve(import.meta.dirname, "dist"),
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, "src/sw.ts"),
      formats: ["iife"],
      name: "riskarmDemo",
      fileName: () => "sw.js",
    },
  },
});
