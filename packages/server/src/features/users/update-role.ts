import { type UserResponse, updateUserRoleSchema } from "@riskarm/shared";
import { and, eq, exists, ne } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { apiTokens, users } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { actorIsStillAdmin, guardedWriteMissResponse } from "./admin-guard";
import { userIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 自分の権限は変更させない。最後の管理者が自分を外して、管理者がいなくなることを防ぐ */
export const updateUserRoleHandler = factory.createHandlers(
  zValidator("param", userIdParamSchema),
  zValidator("json", updateUserRoleSchema),
  async (c) => {
    const db = c.get("db");
    const actor = authenticatedUser(c);
    const { id: targetId } = c.req.valid("param");
    const { isAdmin } = c.req.valid("json");

    if (actor.id === targetId) {
      return c.json({ error: "自身の管理者権限は変更できません" }, 400);
    }

    const [[updated]] = await runBatch(db, [
      db
        .update(users)
        .set({ isAdmin })
        .where(
          and(eq(users.id, targetId), ne(users.isAdmin, isAdmin), actorIsStillAdmin(db, actor.id)),
        )
        .returning({ id: users.id, username: users.username, isAdmin: users.isAdmin }),
      // 管理者に戻したときにトークンまで管理者に戻らないよう、対象が管理者でなくなっていれば admin を外す
      db
        .update(apiTokens)
        .set({ admin: false })
        .where(
          and(
            eq(apiTokens.userId, targetId),
            eq(apiTokens.admin, true),
            exists(
              db
                .select({ id: users.id })
                .from(users)
                .where(and(eq(users.id, targetId), eq(users.isAdmin, false))),
            ),
          ),
        ),
    ]);
    if (!updated) {
      // 対象がいて書き込まれなかったのは、すでに同じ権限だったとき。変更していないので通知しない
      return guardedWriteMissResponse(c, actor.id, targetId, {
        onTargetExists: (target) => c.json<UserResponse>(target, 200),
      });
    }

    notify(c, {
      kind: "user.roleChanged",
      actor: actor.username,
      user: updated.username,
      isAdmin: updated.isAdmin,
    });

    return c.json<UserResponse>(updated, 200);
  },
);
