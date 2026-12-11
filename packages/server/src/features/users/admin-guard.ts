import { ADMIN_REQUIRED, type UserResponse } from "@riskarm/shared";
import { and, eq, exists, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { users } from "../../db/schema";
import { USER_NOT_FOUND } from "./schema";

type Db = AppEnv["Variables"]["db"];

/**
 * 操作者が今も管理者であるという条件。管理者による他のユーザーへの書き込みの各文の where に入れる。
 * adminRequired は書き込みより前に確かめるので、2人の管理者が同時に互いを外すと管理者が 0 人になる。
 * 書き込みの文の中で確かめれば、D1 が文を順に実行するので後の文は 0 行になる
 */
export function actorIsStillAdmin(db: Db, actorId: number) {
  const actor = alias(users, "actor");
  return exists(
    db
      .select({ id: actor.id })
      .from(actor)
      .where(and(eq(actor.id, actorId), eq(actor.isAdmin, true))),
  );
}

interface GuardedWriteMissOptions {
  /** 対象のユーザーが今もいるときの応答。省略すると対象が無いときと同じく 404 */
  onTargetExists?: (target: UserResponse) => Response;
}

/**
 * actorIsStillAdmin を付けた書き込みが 0 行だったときの応答。
 * 操作者が管理者でなくなっていれば 403、対象のユーザーが無ければ 404。操作者と対象を1回で読む
 */
export async function guardedWriteMissResponse(
  c: Context<AppEnv>,
  actorId: number,
  targetId: number,
  { onTargetExists }: GuardedWriteMissOptions = {},
) {
  const rows = await c
    .get("db")
    .select({ id: users.id, username: users.username, isAdmin: users.isAdmin })
    .from(users)
    .where(inArray(users.id, [actorId, targetId]))
    .all();
  if (!rows.find((row) => row.id === actorId)?.isAdmin) {
    return c.json(ADMIN_REQUIRED, 403);
  }
  const target = rows.find((row) => row.id === targetId);
  if (target && onTargetExists) {
    return onTargetExists(target);
  }
  return c.json({ error: USER_NOT_FOUND }, 404);
}
