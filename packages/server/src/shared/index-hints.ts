import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

/**
 * `+column = value`。主キーで引く文の、ほかの列の条件に使う。
 * 単項の + でこの列の索引を使わせず、主キーで引かせる（deleted などの索引を選ぶと、id ごとに索引と表の 2 行を読む）。
 *
 * INTEGER の列（boolean や外部キーの id を含む）だけに使う。単項の + は列の型親和性を外すので、
 * TEXT などの列では比べる値の型変換が変わり、`column = value` と結果が異なることがある
 *
 * @example
 * db.update(findings).set(values).where(and(inJsonArray(findings.id, ids), eqWithoutIndex(findings.deleted, 0)));
 */
export function eqWithoutIndex(column: SQLWrapper, value: number): SQL {
  return sql`+${column} = ${value}`;
}
