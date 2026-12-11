import { type FindingListResponse, FindingStatus, findingListQuerySchema } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings, users } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { domainVisibleTo } from "../domains/query";
import { listFindingItems } from "../findings/query";
import { USER_NOT_FOUND, userIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/**
 * ユーザーが担当（assigned）する Finding、またはレビュー待ち（reviewer）の Finding の一覧ハンドラ。
 * レビュー待ちは、レビュアーに割り当てられていて状況が COMPLETED（レビュー待ち）のものに限る
 */
export function userFindingsHandler(role: "assigned" | "reviewer") {
  const roleColumn = role === "assigned" ? findings.assignedUserId : findings.reviewerUserId;

  return factory.createHandlers(
    zValidator("param", userIdParamSchema),
    zValidator("query", findingListQuerySchema),
    async (c) => {
      const db = c.get("db");
      const { id: targetId } = c.req.valid("param");

      const user = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, targetId))
        .get();
      if (!user) {
        return c.json({ error: USER_NOT_FOUND }, 404);
      }

      const where = and(
        eq(roleColumn, targetId),
        role === "reviewer" ? eq(findings.status, FindingStatus.COMPLETED) : undefined,
        eq(findings.deleted, false),
        domainVisibleTo(authenticatedUser(c)),
      );
      return c.json<FindingListResponse>(
        await listFindingItems(db, c.req.valid("query"), where),
        200,
      );
    },
  );
}
