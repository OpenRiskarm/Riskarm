import {
  type BulkDeleteResponse,
  type BulkRestoreResponse,
  bulkIdsSchema,
  type RevisionEntity,
} from "@riskarm/shared";
import { and, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { createFactory } from "hono/factory";
import type { AppEnv, SafeUser } from "../app";
import { recordRevision } from "../features/revisions/record";
import { authenticatedUser } from "../middleware/auth";
import { runBatch } from "./batch";
import { eqWithoutIndex } from "./index-hints";
import { inJsonArray } from "./json-each";
import { actorName, type NotificationEvent, notify } from "./notifications";
import { type SoftDeletableTable, softDeleteSet } from "./soft-delete";
import { zValidator } from "./validator";

type Db = AppEnv["Variables"]["db"];
type SoftDeletableIdTable = SoftDeletableTable & { id: SQLiteColumn };

const factory = createFactory<AppEnv>();

/** 行の id を昇順に並べる。一括操作の応答の id の並びにする */
export const sortedIds = (rows: readonly { id: number }[]) =>
  rows.map((row) => row.id).sort((a, b) => a - b);

/**
 * ids の行のうち、論理削除（deleted が true）なら削除されていない行、復元なら削除済みの行の条件。
 * 主キーで引かせるので、deleted の索引は使わせない
 */
export const setDeletedTarget = (
  table: SoftDeletableIdTable,
  ids: readonly number[],
  deleted: boolean,
  condition?: SQL,
) => and(inJsonArray(table.id, ids), eqWithoutIndex(table.deleted, deleted ? 0 : 1), condition);

/**
 * where の行を論理削除・復元し、変えた行の id を返す文。batch に渡すまで実行されない
 *
 * @example
 * const where = setDeletedTarget(flows, ids, true);
 * const [deleted] = await runBatch(db, [setDeletedWhere(db, flows, where, true)]);
 */
export const setDeletedWhere = (
  db: Db,
  table: SoftDeletableIdTable,
  where: SQL | undefined,
  deleted: boolean,
) =>
  db
    .update(table)
    .set(softDeleteSet(table, deleted))
    .where(where)
    // 表を型引数にしないので、id の列の型（number）を式の側で与える
    .returning({ id: sql<number>`${table.id}` });

interface BulkSetDeletedOptions {
  table: SoftDeletableIdTable;
  /** true は一括削除、false は一括復元 */
  deleted: boolean;
  /** 単体の削除・復元と同じ追加の条件 */
  condition?: (user: SafeUser) => SQL | undefined;
  /** 更新履歴を残す対象。残さない表では省略する */
  revision?: RevisionEntity;
  /** 1 件以上変えたときの通知 */
  event?: (actor: string, count: number) => NotificationEvent;
}

/**
 * 一括の論理削除（POST /bulk/delete）と復元（POST /bulk/restore）。要求の id のうち、
 * 対象外（存在しない・すでに同じ状態・条件に合わない）の行は変えずに除き、変えた行の id を昇順で返す
 *
 * @example
 * flows.post("/bulk/delete", adminRequired, ...bulkSetDeletedHandler({ table: flows, deleted: true }));
 */
export function bulkSetDeletedHandler({
  table,
  deleted,
  condition,
  revision,
  event,
}: BulkSetDeletedOptions) {
  return factory.createHandlers(zValidator("json", bulkIdsSchema), async (c) => {
    const db = c.get("db");
    const { ids } = c.req.valid("json");
    const user = authenticatedUser(c);
    const where = setDeletedTarget(table, ids, deleted, condition?.(user));

    const change = setDeletedWhere(db, table, where, deleted);
    const changed = revision
      ? (
          await runBatch(db, [
            recordRevision(db, {
              entity: revision,
              where,
              next: { deleted },
              userId: user.id,
              now: new Date().toISOString(),
            }),
            change,
          ])
        )[1]
      : (await runBatch(db, [change]))[0];

    if (event && changed.length > 0) notify(c, event(actorName(c), changed.length));
    const changedIds = sortedIds(changed);
    return deleted
      ? c.json<BulkDeleteResponse>({ deletedIds: changedIds }, 200)
      : c.json<BulkRestoreResponse>({ restoredIds: changedIds }, 200);
  });
}
