import type { Database } from "sql.js";
// wasm を JS に含む build。wasm の置き場所（base）に依存せず、Node のテストでも同じものが動く
import initSqlJs from "sql.js/dist/sql-wasm-inline.js";
import seedSql from "../../server/seed.sql?raw";

export type Migration = { name: string; sql: string };

// 既定の診断観点とテンプレートの文を更新する migration は、デモの seed の行に関係しないので適用しない
const migrationFiles = import.meta.glob<string>(
  ["../../server/src/db/migrations/*.sql", "!../../server/src/db/migrations/*_seed_wording*.sql"],
  { query: "?raw", import: "default", eager: true },
);

export const MIGRATIONS: Migration[] = Object.entries(migrationFiles)
  .map(([path, sql]) => ({ name: path.slice(path.lastIndexOf("/") + 1), sql }))
  .sort((a, b) => (a.name < b.name ? -1 : 1));

/**
 * 保存した内容から DB を開く。保存がなければ新しく作り、seed を入れる。
 * デモを更新した後に開いたときのため、適用済みの migration を記録し、未適用の分だけ適用する
 */
export async function openDatabase(
  snapshot: Uint8Array | undefined,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<Database> {
  // sql.js は wasm の読み込みを1回だけ行い、2回目からは同じ結果を返す
  const db = new (await initSqlJs()).Database(snapshot);
  // D1 は外部キーを常に強制する
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("CREATE TABLE IF NOT EXISTS demo_migrations (name TEXT PRIMARY KEY NOT NULL)");

  const applied = new Set(
    db.exec("SELECT name FROM demo_migrations")[0]?.values.map(([name]) => String(name)),
  );
  for (const migration of migrations) {
    if (applied.has(migration.name)) continue;
    db.exec("BEGIN");
    try {
      db.exec(migration.sql);
      db.run("INSERT INTO demo_migrations (name) VALUES (?)", [migration.name]);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw new Error(`migration ${migration.name} を適用できません: ${String(error)}`, {
        cause: error,
      });
    }
  }

  if (!snapshot) db.exec(seedSql);
  return db;
}
