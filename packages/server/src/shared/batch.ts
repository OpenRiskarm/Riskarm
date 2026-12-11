import type { BatchItem, BatchResponse } from "drizzle-orm/batch";
import type { AppEnv } from "../app";

/**
 * 複数の文を D1 の batch で1つのトランザクションとして実行する（D1 に対話的トランザクションは無い）。
 * テストの better-sqlite3 には batch が無いので、順に実行する。
 */
export async function runBatch<U extends BatchItem<"sqlite">, T extends Readonly<[U, ...U[]]>>(
  db: AppEnv["Variables"]["db"],
  statements: T,
): Promise<BatchResponse<T>> {
  if (typeof (db as Partial<typeof db>).batch === "function") {
    return db.batch(statements);
  }
  const results: unknown[] = [];
  for (const statement of statements) {
    results.push(await statement);
  }
  return results as BatchResponse<T>;
}
