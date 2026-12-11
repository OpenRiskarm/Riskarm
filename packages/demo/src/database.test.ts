import { describe, expect, it } from "vitest";
import { createD1 } from "./d1";
import { MIGRATIONS, openDatabase } from "./database";

const EMPTY_DATABASE = new Uint8Array();

describe("openDatabase", () => {
  it("保存した DB を開くと、未適用の migration だけを適用する", async () => {
    const old = await openDatabase(EMPTY_DATABASE, MIGRATIONS.slice(0, 3));
    const reopened = await openDatabase(old.export());

    const applied = reopened.exec("SELECT name FROM demo_migrations ORDER BY name")[0].values;
    expect(applied.map(([name]) => name)).toEqual(MIGRATIONS.map((m) => m.name));
  });

  it("新しく作った DB には seed のユーザーが入っている", async () => {
    const db = await openDatabase(undefined);
    const users = db.exec("SELECT username FROM users ORDER BY id")[0].values.flat();
    expect(users).toEqual(expect.arrayContaining(["admin", "engineer", "reviewer"]));
  });
});

describe("createD1", () => {
  it("batch の途中の文が失敗したら、それより前の文も取り消す", async () => {
    const db = await openDatabase(EMPTY_DATABASE, []);
    db.exec("CREATE TABLE t (x INTEGER NOT NULL)");
    const d1 = createD1(db);

    await expect(
      d1.batch([
        d1.prepare("INSERT INTO t (x) VALUES (?)").bind(1),
        d1.prepare("INSERT INTO t (x) VALUES (?)").bind(null),
      ]),
    ).rejects.toThrow(/NOT NULL/);
    expect(db.exec("SELECT count(*) FROM t")[0].values[0][0]).toBe(0);
  });
});
