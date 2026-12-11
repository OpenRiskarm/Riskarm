/**
 * Worker の起動に必須のシークレット。ローカルは .env（.env.example を参照）、本番は `wrangler secret put`、
 * プレビューは `wrangler preview base-config secret put` で設定する。
 * wrangler.toml の [vars] には置かない（平文でコミットされ、デプロイ時に同名のシークレットを上書きする）。
 */
export const REQUIRED_SECRETS = ["JWT_SECRET", "ATTACHMENT_SIGNING_KEY"] as const;

export type RequiredSecret = (typeof REQUIRED_SECRETS)[number];

type SecretSource = Partial<Record<RequiredSecret, string>> | undefined;

/** 必須の設定が欠けているときの 500 の本文。管理者が設定を直せるよう、欠けているものを示す */
export const CONFIG_ERROR = {
  jwtSecret: "サーバーの設定に誤りがあります（JWT_SECRET が設定されていません）",
  database: "サーバーの設定に誤りがあります（データベースを利用できません）",
} as const;

export class MissingConfigurationError extends Error {
  constructor(public readonly missing: string) {
    super(
      `必要な環境変数が設定されていません: ${missing}\n` +
        "ローカル開発では .env.example をコピーして .env を作成してください。\n" +
        "本番では `pnpm exec wrangler secret put <NAME> --env production`、\n" +
        "プレビューでは `pnpm exec wrangler preview base-config secret put <NAME> --env production` で設定してください。",
    );
    this.name = "MissingConfigurationError";
  }
}

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

/** 未設定の必須シークレットを「すべて」返す（最初の1件で打ち切らない） */
export function findMissingSecrets(env: SecretSource): RequiredSecret[] {
  return REQUIRED_SECRETS.filter((name) => isBlank(env?.[name]));
}

/** 必須シークレットを取得する。未設定なら変数名を明示した例外を投げる。 */
export function requireSecret(env: SecretSource, name: RequiredSecret): string {
  const value = env?.[name];
  if (isBlank(value)) {
    throw new MissingConfigurationError(name);
  }
  return value as string;
}
