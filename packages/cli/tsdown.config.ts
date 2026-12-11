import { defineConfig } from "tsdown";

// シェルが node で直接起動できるよう、依存を含めた 1 ファイルにする
export default defineConfig({
  entry: ["src/cli.ts"],
  platform: "node",
  target: "node22",
  format: "esm",
  deps: { alwaysBundle: [/.*/] },
});
