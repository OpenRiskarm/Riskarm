import { copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, mergeConfig } from "vite";
import clientConfig from "../client/vite.config.ts";

const outDir = resolve(import.meta.dirname, "dist");

// クライアントをデモの mode で build する。Service Worker は vite.sw.config.ts で同じ outDir に出力する
export default mergeConfig(
  clientConfig,
  defineConfig({
    root: resolve(import.meta.dirname, "../client"),
    mode: "demo",
    base: process.env.DEMO_BASE ?? "/Riskarm/",
    build: { outDir, emptyOutDir: true },
    // /api は Service Worker が受ける。client の dev の proxy を preview で引き継がない
    preview: { proxy: {} },
    plugins: [
      {
        // GitHub Pages は存在しないパスに 404.html を返す。深い URL を直接開いても画面を表示するため
        name: "spa-fallback",
        apply: "build",
        closeBundle: () => copyFile(resolve(outDir, "index.html"), resolve(outDir, "404.html")),
      },
    ],
  }),
);
