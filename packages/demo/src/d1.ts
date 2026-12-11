import type { Database, SqlValue } from "sql.js";

type Row = Record<string, SqlValue>;

/**
 * sql.js の DB を、drizzle の D1 ドライバが呼ぶ範囲の D1 の API にする。
 * drizzle は prepare を文の組み立てのたびに呼び、batch に入る文にも呼ぶので、コンパイルは実行するときに行う。
 */
export function createD1(db: Database) {
  const query = <T>(
    sql: string,
    params: SqlValue[],
    read: (stmt: ReturnType<Database["prepare"]>) => T,
  ) => {
    const stmt = db.prepare(sql);
    try {
      stmt.bind(params);
      const rows: T[] = [];
      while (stmt.step()) rows.push(read(stmt));
      return rows;
    } finally {
      stmt.free();
    }
  };

  class BoundStatement {
    constructor(
      readonly sql: string,
      readonly params: SqlValue[],
    ) {}

    bind(...params: SqlValue[]) {
      return new BoundStatement(this.sql, params);
    }

    objects(): Row[] {
      return query(this.sql, this.params, (stmt) => stmt.getAsObject());
    }

    async all() {
      return { results: this.objects(), success: true, meta: {} };
    }

    async raw() {
      return query(this.sql, this.params, (stmt) => stmt.get());
    }

    async run() {
      this.objects();
      return { results: [], success: true, meta: { changes: db.getRowsModified() } };
    }
  }

  return {
    prepare: (sql: string) => new BoundStatement(sql, []),
    /** D1 と同じく、すべての文を1つのトランザクションで実行する。1つでも失敗すれば全体を取り消す */
    async batch(statements: BoundStatement[]) {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => ({
          results: statement.objects(),
          success: true,
          meta: {},
        }));
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
