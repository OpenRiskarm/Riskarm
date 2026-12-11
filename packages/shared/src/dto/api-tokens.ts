import { z } from "zod";

/** セッションの JWT（eyJ で始まる）と区別するための接頭辞 */
export const API_TOKEN_PREFIX = "rk_";

export const API_TOKEN_EXPIRY_DAYS = [30, 90, 365] as const;

export const createApiTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "名前を入力してください")
    .max(100, "名前は100文字以内で入力してください"),
  expiresInDays: z.literal(API_TOKEN_EXPIRY_DAYS, "有効期限を選択してください"),
  /** GET と HEAD だけを許すトークンにする。診断用アカウントのパスワードを含むすべてのデータを読める */
  readOnly: z.boolean().default(false),
  /**
   * 管理者として扱うトークンにする。管理者が自分のトークンを作るときだけ指定できる。
   * ユーザーの管理、設定、トークンの管理、パスワードの変更は、このトークンでも行えない
   */
  admin: z.boolean().default(false),
});

export type CreateApiTokenInput = z.input<typeof createApiTokenSchema>;

/** 管理者が他のユーザーのトークンを作るときの入力。管理者の権限は本人だけが付けられる */
export const createUserApiTokenSchema = createApiTokenSchema.extend({
  admin: z.literal(false, "他のユーザーのトークンには管理者の権限を付けられません").default(false),
});

export type ApiTokenResponse = {
  id: number;
  name: string;
  admin: boolean;
  readOnly: boolean;
  createdAt: string;
  expiresAt: string;
};

/** token は作成時の応答にだけ含める。サーバはハッシュだけを保存する */
export type CreateApiTokenResponse = ApiTokenResponse & { token: string };
