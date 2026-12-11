import { getTableColumns, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable, SQLiteUpdateSetSource } from "drizzle-orm/sqlite-core";

export type SoftDeletableTable = SQLiteTable & { deleted: SQLiteColumn; deletedAt: SQLiteColumn };

/**
 * 論理削除（deleted が true）と復元（false）の更新内容。
 * 表に version の列があれば 1 増やし（開いている編集画面の保存を競合にする）、updatedAt の列があれば今の時刻にする。
 *
 * @example
 * db.update(endpoints).set(softDeleteSet(endpoints, true)).where(eq(endpoints.id, id))
 */
export function softDeleteSet<T extends SoftDeletableTable>(
  table: T,
  deleted: boolean,
): SQLiteUpdateSetSource<T> {
  const now = new Date().toISOString();
  const columns: Record<string, SQLiteColumn> = getTableColumns(table);
  return {
    deleted,
    deletedAt: deleted ? now : null,
    ...(columns.updatedAt && { updatedAt: now }),
    ...(columns.version && { version: sql`${columns.version} + 1` }),
  } as SQLiteUpdateSetSource<T>;
}
