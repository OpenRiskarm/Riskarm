import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { applyMigrations } from "../test/test-db";

/** 0020 を行のある DB に適用する。それまでの更新を記録していない行は、最も古いバージョンを作成時の内容として示さない */
describe("0020_revisions", () => {
  it("既にあるドメインとテンプレートはバージョン 2 から始め、後から作る行はバージョン 1 から始める", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    applyMigrations(sqlite, (file) => file < "0020");
    sqlite.exec(`
      INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (1, 'd1', '2026-10-01', '2026-10-31', '[]', '2026-10-01');
      INSERT INTO finding_templates (id, title, reproduction_steps, "references") VALUES (1, 't1', '[""]', '[]');
    `);

    applyMigrations(sqlite, (file) => file >= "0020");
    sqlite.exec(`
      INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (2, 'd2', '2026-11-01', '2026-11-30', '[]', '2026-11-01');
      INSERT INTO finding_templates (id, title, reproduction_steps, "references") VALUES (2, 't2', '[""]', '[]');
    `);

    expect(sqlite.prepare("SELECT id, version FROM domains ORDER BY id").all()).toEqual([
      { id: 1, version: 2 },
      { id: 2, version: 1 },
    ]);
    expect(sqlite.prepare("SELECT id, version FROM finding_templates ORDER BY id").all()).toEqual([
      { id: 1, version: 2 },
      { id: 2, version: 1 },
    ]);
  });
});
