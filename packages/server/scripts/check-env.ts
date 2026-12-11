/**
 * pnpm dev / pnpm test:e2e の前に .env の必須キーを検査する。.env が無くても wrangler dev は起動するが
 * 全認証が 500 になり原因が分かりにくいので、欠けているキーを名指しして停止する。
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { findMissingSecrets, REQUIRED_SECRETS } from "../src/lib/env";

const ENV_PATH = resolve(process.cwd(), ".env");
const EXAMPLE_PATH = resolve(process.cwd(), ".env.example");

function fail(message: string): never {
  console.error(`\n[check-env] ${message}\n`);
  process.exit(1);
}

if (!existsSync(ENV_PATH)) {
  fail(
    `.env が見つかりません。\n` +
      `  cp ${existsSync(EXAMPLE_PATH) ? ".env.example" : "<template>"} .env\n` +
      `を実行し、${REQUIRED_SECRETS.join(" / ")} を設定してください。`,
  );
}

process.loadEnvFile(ENV_PATH);
const missing = findMissingSecrets(process.env);

if (missing.length > 0) {
  fail(
    `.env に次の必須項目が設定されていません: ${missing.join(", ")}\n` +
      `.env.example のコメントを参照して値を設定してください。`,
  );
}

console.log(`[check-env] OK (${REQUIRED_SECRETS.join(", ")})`);
