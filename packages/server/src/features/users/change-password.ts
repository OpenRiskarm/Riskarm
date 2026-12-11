import { changePasswordSchema } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { apiTokens, users } from "../../db/schema";
import { hashPassword, verifyPassword } from "../../lib/crypto";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { USER_NOT_FOUND, userIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/**
 * パスワード変更。
 *
 * - 本人: 現行パスワードの提示が必須
 * - 管理者が他人を変更する場合: 現行パスワード不要（初期パスワードのリセット用途）
 * - 管理者が自分自身を変更する場合も現行パスワードは必須
 *   （端末を放置した隙に自アカウントを乗っ取られるのを防ぐ）
 * - 変更したユーザーの API トークンはすべて削除する
 */
export const changePasswordHandler = factory.createHandlers(
  zValidator("param", userIdParamSchema),
  zValidator("json", changePasswordSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const { currentPassword, newPassword } = c.req.valid("json");

    const isSelf = currentUser.id === id;
    if (!isSelf && !currentUser.isAdmin) {
      return c.json({ error: "他のユーザーのパスワードは変更できません" }, 403);
    }

    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      return c.json({ error: USER_NOT_FOUND }, 404);
    }

    if (isSelf) {
      if (!currentPassword) {
        return c.json({ error: "現在のパスワードを入力してください" }, 400);
      }
      if (!(await verifyPassword(currentPassword, target.passwordHash))) {
        return c.json({ error: "現在のパスワードが正しくありません" }, 403);
      }
    }

    // 盗まれたパスワードで発行されたトークンが残らないよう、API トークンも同じバッチで削除する
    await runBatch(db, [
      db
        .update(users)
        .set({ passwordHash: await hashPassword(newPassword) })
        .where(eq(users.id, id)),
      db.delete(apiTokens).where(eq(apiTokens.userId, id)),
    ]);

    return c.json({ success: true, id }, 200);
  },
);
