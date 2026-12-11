import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { users } from "../../db/schema";
import { DUMMY_HASH, verifyPassword } from "../../lib/crypto";
import { CONFIG_ERROR, requireSecret } from "../../lib/env";
import { notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { readSettings } from "../settings/helper";
import { type LoginResponse, loginBodySchema } from "./schema";
import { issueToken } from "./token";

const factory = createFactory<AppEnv>();

export const loginHandler = factory.createHandlers(
  zValidator("json", loginBodySchema),
  async (c) => {
    const db = c.get("db");
    const { username, password } = c.req.valid("json");
    if (!db) {
      console.error("[login] 設定エラー: D1 バインディング DB が利用できません");
      return c.json({ error: CONFIG_ERROR.database }, 500);
    }

    let secret: string;
    try {
      secret = requireSecret(c.env, "JWT_SECRET");
    } catch (err) {
      console.error("[login] 設定エラー:", err instanceof Error ? err.message : err);
      return c.json({ error: CONFIG_ERROR.jwtSecret }, 500);
    }

    const [user] = await db.select().from(users).where(eq(users.username, username)).limit(1);

    // ユーザーが存在しない場合もダミーハッシュ検証を実行（タイミング攻撃・ユーザー列挙対策）
    const hashToVerify = user ? user.passwordHash : DUMMY_HASH;
    const isValid = await verifyPassword(password, hashToVerify);

    if (!user || !isValid) {
      // 文面のエスケープはアダプタ側の責務。ここでは長さだけ抑える
      notify(c, {
        kind: "auth.login.failed",
        attemptedUsername: username.slice(0, 50),
      });
      return c.json({ error: "ユーザー名またはパスワードが違います" }, 401);
    }

    const { sessionTtlDays } = await readSettings(db);
    const token = await issueToken(user, secret, sessionTtlDays * 24 * 60 * 60);

    notify(c, { kind: "auth.login.succeeded", actor: user.username });

    const response: LoginResponse = {
      token,
      user: {
        id: user.id,
        username: user.username,
        isAdmin: user.isAdmin,
      },
    };

    return c.json(response, 200);
  },
);
