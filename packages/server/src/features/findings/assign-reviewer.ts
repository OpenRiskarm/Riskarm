import { assignReviewerSchema, type FindingResponse, VERSION_CONFLICT } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { recordRevision } from "../revisions/record";
import {
  FINDING_NOT_FOUND,
  findAssignableUser,
  loadFindingDetail,
  loadFindingResponse,
  SPECIFIED_USER_NOT_FOUND,
  versionMatchCondition,
} from "./query";
import { findingIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const assignReviewerHandler = factory.createHandlers(
  zValidator("param", findingIdParamSchema),
  zValidator("json", assignReviewerSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const data = c.req.valid("json");

    const item = await loadFindingDetail(db, id, currentUser);
    if (!item) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }

    const isAssignee =
      item.finding.assignedUserId !== null && item.finding.assignedUserId === currentUser.id;
    if (!isAssignee && !currentUser.isAdmin) {
      return c.json({ error: "担当者または管理者のみがレビュアーを変更できます" }, 403);
    }

    // 管理者は運用上の例外として、担当者をそのままレビュアーにできる
    if (
      !currentUser.isAdmin &&
      data.reviewerUserId !== null &&
      data.reviewerUserId === item.finding.assignedUserId
    ) {
      return c.json({ error: "担当者自身をレビュアーに設定することはできません" }, 400);
    }

    const newReviewerUser = await findAssignableUser(db, data.reviewerUserId);
    if (newReviewerUser === undefined) {
      return c.json({ error: SPECIFIED_USER_NOT_FOUND }, 404);
    }

    const now = new Date().toISOString();
    const where = versionMatchCondition(id, data.version, currentUser);
    const [, [updated]] = await runBatch(db, [
      recordRevision(db, {
        entity: "finding",
        where,
        next: { reviewerUserId: data.reviewerUserId },
        userId: currentUser.id,
        now,
      }),
      db
        .update(findings)
        .set({ reviewerUserId: data.reviewerUserId, version: data.version + 1, updatedAt: now })
        .where(where)
        .returning(),
    ]);

    if (!updated) {
      return c.json(VERSION_CONFLICT, 409);
    }

    notify(c, {
      kind: "finding.reviewerChanged",
      actor: actorName(c),
      finding: { id: updated.id, title: updated.title },
      reviewer: newReviewerUser?.username ?? null,
    });

    const response = await loadFindingResponse(db, {
      ...item,
      finding: updated,
      reviewerUser: newReviewerUser,
    });

    return c.json<FindingResponse>(response, 200);
  },
);
