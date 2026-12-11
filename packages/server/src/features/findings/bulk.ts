import {
  bulkAssignFindingsSchema,
  bulkAssignReviewerSchema,
  bulkFindingIdsSchema,
  type FindingBulkAssignResponse,
  type FindingBulkDeleteResponse,
  type FindingBulkRestoreResponse,
} from "@riskarm/shared";
import { and, asc, type SQL, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { setDeletedTarget, setDeletedWhere, sortedIds } from "../../shared/bulk-soft-delete";
import { eqWithoutIndex } from "../../shared/index-hints";
import { inJsonArray } from "../../shared/json-each";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { splitEndpointsOfOtherLocations } from "../authz/query";
import { activeDomainExists } from "../domains/query";
import { recordRevision } from "../revisions/record";
import { findAssignableUser, SPECIFIED_USER_NOT_FOUND } from "./query";

const factory = createFactory<AppEnv>();
type Db = AppEnv["Variables"]["db"];

/** 一括操作の前のバージョンを、更新文と同じ条件の Finding ごとに残す */
const recordFindingRevisions = (
  db: Db,
  where: SQL | undefined,
  next: { deleted: boolean } | Partial<Record<AssignmentField, number | null>>,
  userId: number,
) => recordRevision(db, { entity: "finding", where, next, userId, now: new Date().toISOString() });

/** 削除されていない Finding を削除する（管理者用、adminRequired の後に置く）。削除済みの行は変えない */
export const bulkDeleteFindingsHandler = factory.createHandlers(
  zValidator("json", bulkFindingIdsSchema),
  async (c) => {
    const db = c.get("db");
    const { findingIds } = c.req.valid("json");
    const where = setDeletedTarget(findings, findingIds, true);

    const [, deleted] = await runBatch(db, [
      recordFindingRevisions(db, where, { deleted: true }, authenticatedUser(c).id),
      setDeletedWhere(db, findings, where, true),
    ]);

    if (deleted.length > 0) {
      notify(c, { kind: "finding.bulkDeleted", actor: actorName(c), count: deleted.length });
    }
    return c.json<FindingBulkDeleteResponse>({ deletedIds: sortedIds(deleted) }, 200);
  },
);

/**
 * 削除済みの Finding を復元する（管理者用、adminRequired の後に置く）。
 * 復元と同じトランザクションで、他の利用者のデータの紐づけがあるエンドポイントを分割し直す（restore.ts と同じ）
 */
export const bulkRestoreFindingsHandler = factory.createHandlers(
  zValidator("json", bulkFindingIdsSchema),
  async (c) => {
    const db = c.get("db");
    const { findingIds } = c.req.valid("json");
    const where = setDeletedTarget(findings, findingIds, false);

    const [, restored] = await runBatch(db, [
      recordFindingRevisions(db, where, { deleted: false }, authenticatedUser(c).id),
      setDeletedWhere(db, findings, where, false),
      splitEndpointsOfOtherLocations(db, { findingIds }),
    ]);

    if (restored.length > 0) {
      notify(c, { kind: "finding.bulkRestored", actor: actorName(c), count: restored.length });
    }
    return c.json<FindingBulkRestoreResponse>({ restoredIds: sortedIds(restored) }, 200);
  },
);

type AssignmentField = "assignedUserId" | "reviewerUserId";

/**
 * 担当者かレビュアーをまとめて変え、変えた行と変更前の値を返す。
 * 削除済みの Finding と削除済みのドメインの Finding は管理者でも変えず、すでに同じ値の行はバージョンを増やさない。
 * 変更前の値の読み取りと更新は同じトランザクションで行う
 */
async function changeAssignment(
  db: Db,
  field: AssignmentField,
  value: number | null,
  findingIds: readonly number[],
  extraCondition: SQL | undefined,
  userId: number,
): Promise<FindingBulkAssignResponse["changes"]> {
  const column = findings[field];
  const target = and(
    inJsonArray(findings.id, findingIds),
    eqWithoutIndex(findings.deleted, 0),
    activeDomainExists(findings.domainId),
    sql`${column} IS NOT ${value}`,
    extraCondition,
  );
  const [changes] = await runBatch(db, [
    db
      .select({ id: findings.id, previous: column })
      .from(findings)
      .where(target)
      .orderBy(asc(findings.id)),
    recordFindingRevisions(db, target, { [field]: value }, userId),
    db
      .update(findings)
      .set({
        ...(field === "assignedUserId" ? { assignedUserId: value } : { reviewerUserId: value }),
        version: sql`${findings.version} + 1`,
        updatedAt: new Date().toISOString(),
      })
      .where(target),
  ]);
  return changes;
}

/** 担当者をまとめて変える（管理者用、adminRequired の後に置く） */
export const bulkAssignFindingsHandler = factory.createHandlers(
  zValidator("json", bulkAssignFindingsSchema),
  async (c) => {
    const db = c.get("db");
    const { findingIds, assignedUserId } = c.req.valid("json");

    const assignee = await findAssignableUser(db, assignedUserId);
    if (assignee === undefined) {
      return c.json({ error: SPECIFIED_USER_NOT_FOUND }, 404);
    }

    const changes = await changeAssignment(
      db,
      "assignedUserId",
      assignedUserId,
      findingIds,
      undefined,
      authenticatedUser(c).id,
    );
    if (changes.length > 0) {
      notify(c, {
        kind: "finding.bulkAssigneeChanged",
        actor: actorName(c),
        count: changes.length,
        assignee: assignee?.username ?? null,
      });
    }
    return c.json<FindingBulkAssignResponse>({ changes }, 200);
  },
);

/** レビュアーをまとめて変える。管理者以外は自分が担当者の行だけを変え、自分をレビュアーにはできない */
export const bulkAssignReviewerHandler = factory.createHandlers(
  zValidator("json", bulkAssignReviewerSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { findingIds, reviewerUserId } = c.req.valid("json");

    // 変える行の担当者は自分なので、自分を指定すると担当者をレビュアーにすることになる
    if (!currentUser.isAdmin && reviewerUserId === currentUser.id) {
      return c.json({ error: "担当者自身をレビュアーに設定することはできません" }, 400);
    }

    const reviewer = await findAssignableUser(db, reviewerUserId);
    if (reviewer === undefined) {
      return c.json({ error: SPECIFIED_USER_NOT_FOUND }, 404);
    }

    const changes = await changeAssignment(
      db,
      "reviewerUserId",
      reviewerUserId,
      findingIds,
      currentUser.isAdmin ? undefined : eqWithoutIndex(findings.assignedUserId, currentUser.id),
      currentUser.id,
    );
    if (changes.length > 0) {
      notify(c, {
        kind: "finding.bulkReviewerChanged",
        actor: actorName(c),
        count: changes.length,
        reviewer: reviewer?.username ?? null,
      });
    }
    return c.json<FindingBulkAssignResponse>({ changes }, 200);
  },
);
