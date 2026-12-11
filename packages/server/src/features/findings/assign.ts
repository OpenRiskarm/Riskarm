import { assignFindingSchema, type FindingResponse, VERSION_CONFLICT } from "@riskarm/shared";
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

export const assignFindingHandler = factory.createHandlers(
  zValidator("param", findingIdParamSchema),
  zValidator("json", assignFindingSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const data = c.req.valid("json");

    if (!currentUser.isAdmin) {
      return c.json({ error: "管理者のみが担当者を変更できます" }, 403);
    }

    const item = await loadFindingDetail(db, id, currentUser);
    if (!item) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }

    const newAssignedUser = await findAssignableUser(db, data.assignedUserId);
    if (newAssignedUser === undefined) {
      return c.json({ error: SPECIFIED_USER_NOT_FOUND }, 404);
    }

    const now = new Date().toISOString();
    const where = versionMatchCondition(id, data.version, currentUser);
    const [, [updated]] = await runBatch(db, [
      recordRevision(db, {
        entity: "finding",
        where,
        next: { assignedUserId: data.assignedUserId },
        userId: currentUser.id,
        now,
      }),
      db
        .update(findings)
        .set({ assignedUserId: data.assignedUserId, version: data.version + 1, updatedAt: now })
        .where(where)
        .returning(),
    ]);

    if (!updated) {
      return c.json(VERSION_CONFLICT, 409);
    }

    notify(c, {
      kind: "finding.assigneeChanged",
      actor: actorName(c),
      finding: { id: updated.id, title: updated.title },
      assignee: newAssignedUser?.username ?? null,
    });

    const response = await loadFindingResponse(db, {
      ...item,
      finding: updated,
      assignedUser: newAssignedUser,
    });

    return c.json<FindingResponse>(response, 200);
  },
);
