import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { applyMigrations } from "../test/test-db";

/** 0024 を行のある DB に適用する。遷移フローの指定が無い保存済みの構成に、含めない指定を補う */
describe("0024_report_sections_flows", () => {
  it("付録の要素に flows が無い構成だけに false を補い、ほかの要素と並びは変えない", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    applyMigrations(sqlite, (file) => file < "0024");
    const stored = [
      { kind: "text", title: "はじめに", body: "本文", pageBreakBefore: false },
      { kind: "appendix", enabled: false },
      { kind: "summary" },
      { kind: "findings" },
    ];
    const insert = sqlite.prepare(
      "INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at, report_sections) VALUES (?, ?, '2026-10-01', '2026-10-31', '[]', '2026-10-01', ?)",
    );
    insert.run(1, "保存済み", JSON.stringify(stored));
    insert.run(
      2,
      "指定あり",
      JSON.stringify([
        ...stored.slice(0, 1),
        { kind: "appendix", enabled: true, flows: true },
        ...stored.slice(2),
      ]),
    );
    insert.run(3, "既定", null);

    applyMigrations(sqlite, (file) => file >= "0024");

    const sections = (
      sqlite.prepare("SELECT report_sections AS s FROM domains ORDER BY id").all() as {
        s: string | null;
      }[]
    ).map(({ s }) => (s === null ? null : JSON.parse(s)));
    expect(sections[0]).toEqual([
      stored[0],
      { kind: "appendix", enabled: false, flows: false },
      ...stored.slice(2),
    ]);
    expect(sections[1][1]).toEqual({ kind: "appendix", enabled: true, flows: true });
    expect(sections[2]).toBeNull();
  });
});
