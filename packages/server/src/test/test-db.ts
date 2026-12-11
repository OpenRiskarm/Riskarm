import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "../db/schema";

export type TestSqlite = InstanceType<typeof Database>;
export type TestDatabase = BetterSQLite3Database<typeof schema>;

const MIGRATIONS_DIR = join(import.meta.dirname, "../db/migrations");

/** drizzle-kit が挿入する文区切り。`;` で割るとJSON関数や複数行INSERTが壊れる */
const STATEMENT_SEPARATOR = "--> statement-breakpoint";

/**
 * マイグレーションをファイル名の順に適用する。
 * include で一部だけ適用し、その間に行を入れると、行のある DB へのマイグレーションを検証できる
 */
export function applyMigrations(
  sqlite: TestSqlite,
  include: (file: string) => boolean = () => true,
): void {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql") && include(f))
    .sort();

  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    for (const statement of sql.split(STATEMENT_SEPARATOR)) {
      if (statement.trim()) sqlite.exec(statement);
    }
  }
}

/**
 * 文の EXPLAIN QUERY PLAN の各段階（detail）を返す。D1 の読み取り行数に効く索引の選び方を確かめる。
 * 値は計画に影響しないので、バインドの数だけ 1 を渡す
 *
 * @example
 * expect(explainQueryPlan(sqlite, statement)).toContain("SEARCH findings USING INTEGER PRIMARY KEY (rowid=?)");
 */
export function explainQueryPlan(sqlite: TestSqlite, statement: string): string[] {
  const bindings = Array.from({ length: statement.split("?").length - 1 }, () => 1);
  const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${statement}`).all(...bindings) as {
    detail: string;
  }[];
  return plan.map((row) => row.detail);
}

/**
 * 本番と同じマイグレーションから組み立てたインメモリDBを返す。
 * スキーマを二重管理しないことで、マイグレーション自体もテストの土台として検証される。
 */
export function createTestDb(): { db: TestDatabase; sqlite: TestSqlite } {
  const sqlite = new Database(":memory:");
  // D1 は外部キーを常に強制する。適用前に有効化しないと、テーブル再作成を含む
  // マイグレーションが D1 でだけ ON DELETE CASCADE を発火させても検出できない。
  sqlite.pragma("foreign_keys = ON");
  applyMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  return { db, sqlite };
}
