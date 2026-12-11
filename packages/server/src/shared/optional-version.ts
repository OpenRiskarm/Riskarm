import { and, eq, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { AppEnv } from "../app";

type Db = AppEnv["Variables"]["db"];

/**
 * 同期 CLI だけが version を送る表の楽観ロック。送られたときだけ、一致を更新の条件にする
 * （画面は送らないので、後の保存が有効のまま）。version は送られなくても更新のたびに増やす
 *
 * @example
 * db.update(attributes).set({ ...changes, version: nextVersion(attributes.version) })
 *   .where(and(eq(attributes.id, id), versionMatches(attributes.version, version)))
 */
export const versionMatches = (column: SQLiteColumn, version: number | undefined) =>
  version === undefined ? undefined : eq(column, version);

export const nextVersion = (column: SQLiteColumn) => sql`${column} + 1`;

/**
 * 更新が 0 行だったときの理由。version を送っていて、version 以外の条件に合う行があれば不一致（409）
 *
 * @returns 不一致なら true。行が無い（404）なら false
 */
export async function isVersionConflict(
  db: Db,
  table: SQLiteTable,
  where: SQL | undefined,
  version: number | undefined,
): Promise<boolean> {
  if (version === undefined) return false;
  const [row] = await db.select({ found: sql`1` }).from(table).where(and(where)).limit(1);
  return row !== undefined;
}
