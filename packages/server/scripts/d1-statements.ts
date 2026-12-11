import { unstable_splitSqlQuery } from "wrangler";

/** D1 が受け付ける 1 つの SQL 文の長さの上限 */
export const D1_MAX_STATEMENT_BYTES = 100_000;

/**
 * wrangler d1 migrations apply / execute と同じ分割で SQL を文に分ける。
 * wrangler の分割は CASE を BEGIN…END と同じ複合文の始まりとして扱い、後ろが空白か ; の END で閉じる。
 * `END,` や `END)` では閉じず、後ろの文がすべて 1 文にまとまり、D1 で SQLITE_TOOBIG のエラーになる
 */
export function splitForD1(sql: string): string[] {
  return unstable_splitSqlQuery(sql);
}

/** SQL が wrangler の分割で expectedCount 個の文に分かれ、どの文も D1 の上限以下であることを確かめる */
export function assertD1Statements(sql: string, expectedCount: number) {
  const statements = splitForD1(sql);
  if (statements.length !== expectedCount) {
    throw new Error(
      `wrangler の分割で ${statements.length} 文になりました（${expectedCount} 文のはず）。CASE の END の後ろに空白があるか確かめてください`,
    );
  }
  const tooLong = statements.find((s) => Buffer.byteLength(s) > D1_MAX_STATEMENT_BYTES);
  if (tooLong) {
    throw new Error(
      `D1 の 1 文の上限（${D1_MAX_STATEMENT_BYTES} バイト）を超える文があります。文を変える行を分けてください: ${tooLong.slice(0, 120)}`,
    );
  }
}
