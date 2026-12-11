import { describe, expect, it } from "vitest";
import { createTestDb } from "./test-db";

type ColumnInfo = { name: string; dflt_value: string | null; notnull: number };

/**
 * テスト用DBは本番と同じマイグレーションから組み立てる。手書きのDDLを別に持つと、
 * 本番では NOT NULL で失敗する INSERT がテストだけ既定値で通ってしまう。
 */
describe("createTestDb", () => {
  const { sqlite } = createTestDb();
  const columns = (table: string) =>
    sqlite.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
  const column = (table: string, name: string) => columns(table).find((c) => c.name === name);

  it("JSON列にマイグレーションに無い既定値を追加していない", () => {
    expect(column("domains", "survey_items")?.dflt_value).toBeNull();
    expect(column("findings", "reproduction_steps")?.dflt_value).toBeNull();
    expect(column("finding_templates", "references")?.dflt_value).toBeNull();
  });

  // drizzle-kit は ALTER TABLE ADD の外部キーに ON DELETE を出力しないため、生成後に手で追記している
  it("ALTER TABLE で追加した外部キーもスキーマどおりの ON DELETE を持つ", () => {
    const foreignKeys = sqlite.prepare("PRAGMA foreign_key_list(findings)").all() as {
      from: string;
      on_delete: string;
    }[];
    expect(foreignKeys.find((fk) => fk.from === "perspective_id")?.on_delete).toBe("SET NULL");
    const perspectiveForeignKeys = sqlite
      .prepare("PRAGMA foreign_key_list(perspectives)")
      .all() as { from: string; on_delete: string }[];
    expect(perspectiveForeignKeys.find((fk) => fk.from === "domain_id")?.on_delete).toBe("CASCADE");
  });
});
