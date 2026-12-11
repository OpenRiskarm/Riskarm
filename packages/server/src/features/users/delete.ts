import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings, testItems, users } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { recordRevision } from "../revisions/record";
import { actorIsStillAdmin, guardedWriteMissResponse } from "./admin-guard";
import { type DeleteUserResponse, userIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const deleteUserHandler = factory.createHandlers(
  zValidator("param", userIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id: targetId } = c.req.valid("param");

    if (currentUser.id === targetId) {
      return c.json({ error: "自身のユーザーアカウントは削除できません" }, 400);
    }

    // 対象の存在は削除の文の結果で確かめる。どの文も操作者が今も管理者のときだけ書き込む
    const actorIsAdmin = actorIsStillAdmin(db, currentUser.id);

    // 担当者・レビュアーを外すのも Finding の変更なので、バージョンを上げて更新履歴に残す
    // （開いている編集画面の保存は競合になる）
    const now = new Date().toISOString();
    const assignedWhere = and(eq(findings.assignedUserId, targetId), actorIsAdmin);
    const reviewerWhere = and(eq(findings.reviewerUserId, targetId), actorIsAdmin);
    const resetAssigned = db
      .update(findings)
      .set({ assignedUserId: null, version: sql`${findings.version} + 1` })
      .where(assignedWhere);

    const resetReviewer = db
      .update(findings)
      .set({ reviewerUserId: null, version: sql`${findings.version} + 1` })
      .where(reviewerWhere);

    const resetTestAssignee = db
      .update(testItems)
      .set({ assigneeUserId: null })
      .where(and(eq(testItems.assigneeUserId, targetId), actorIsAdmin));

    const deleteUser = db
      .delete(users)
      .where(and(eq(users.id, targetId), actorIsAdmin))
      .returning({ id: users.id });

    const [, , , , , deleted] = await runBatch(db, [
      recordRevision(db, {
        entity: "finding",
        where: assignedWhere,
        next: { assignedUserId: null },
        userId: currentUser.id,
        now,
      }),
      resetAssigned,
      recordRevision(db, {
        entity: "finding",
        where: reviewerWhere,
        next: { reviewerUserId: null },
        userId: currentUser.id,
        now,
      }),
      resetReviewer,
      resetTestAssignee,
      deleteUser,
    ]);
    if (deleted.length === 0) {
      return guardedWriteMissResponse(c, currentUser.id, targetId);
    }

    return c.json<DeleteUserResponse>({ success: true, id: targetId }, 200);
  },
);
