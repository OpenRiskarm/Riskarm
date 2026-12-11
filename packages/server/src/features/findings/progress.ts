import {
  canProgress,
  type FindingResponse,
  getNextStatus,
  progressFindingSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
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
  loadFindingDetail,
  loadFindingResponse,
  versionMatchCondition,
} from "./query";
import { findingIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const progressFindingHandler = factory.createHandlers(
  zValidator("param", findingIdParamSchema),
  zValidator("json", progressFindingSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const data = c.req.valid("json");

    const item = await loadFindingDetail(db, id, currentUser);
    if (!item) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }

    const nextStatus = getNextStatus(item.finding.status, data.action);
    if (!nextStatus) {
      return c.json({ error: "現在の進捗からは指定のアクションを実行できません" }, 400);
    }

    const hasPermission = canProgress(item.finding.status, data.action, currentUser, {
      assignedUserId: item.finding.assignedUserId,
      reviewerUserId: item.finding.reviewerUserId,
    });

    if (!hasPermission) {
      return c.json({ error: "この進捗操作を実行する権限がありません" }, 403);
    }

    const now = new Date().toISOString();
    const where = versionMatchCondition(id, data.version, currentUser);
    const [, [updated]] = await runBatch(db, [
      recordRevision(db, {
        entity: "finding",
        where,
        next: { status: nextStatus },
        userId: currentUser.id,
        now,
      }),
      db
        .update(findings)
        .set({ status: nextStatus, version: data.version + 1, updatedAt: now })
        .where(where)
        .returning(),
    ]);

    if (!updated) {
      return c.json(VERSION_CONFLICT, 409);
    }

    notify(c, {
      kind: "finding.statusChanged",
      actor: actorName(c),
      finding: { id: updated.id, title: updated.title },
      from: item.finding.status,
      to: nextStatus,
    });

    const response = await loadFindingResponse(db, { ...item, finding: updated });

    return c.json<FindingResponse>(response, 200);
  },
);
