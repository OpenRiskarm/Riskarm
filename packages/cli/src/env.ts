import { join } from "node:path";

/** 設定の誤り。入口が内容を示して終了する */
export class ConfigError extends Error {}

function readBaseUrl(value: string | undefined): string {
  if (!value) {
    throw new ConfigError("RISKARM_URL を設定してください（例: https://riskarm.example.com）");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`RISKARM_URL が URL ではありません: ${value}`);
  }
  // トークンを平文で送らないよう、http は手元の開発サーバーだけに許す
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) {
    throw new ConfigError(
      `RISKARM_URL は https にしてください（http は localhost だけで使えます）: ${value}`,
    );
  }
  return value;
}

/**
 * 接続先と API トークンを環境変数から読む。dir（既定は起動したディレクトリ）の .env も読み、
 * 既に設定してある環境変数を優先する
 *
 * @throws ConfigError 設定が無いか、誤っているとき
 */
export function readConnection(dir = process.cwd()): { baseUrl: string; token: string } {
  try {
    process.loadEnvFile(join(dir, ".env"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new ConfigError(`.env を読み込めません: ${(error as Error).message}`);
    }
  }
  const baseUrl = readBaseUrl(process.env.RISKARM_URL);
  const token = process.env.RISKARM_TOKEN;
  if (!token) {
    throw new ConfigError(
      "RISKARM_TOKEN を設定してください。Riskarm の APIトークン画面で作成できます",
    );
  }
  return { baseUrl, token };
}
