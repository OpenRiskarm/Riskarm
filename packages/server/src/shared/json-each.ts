import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

/**
 * `column IN (SELECT value FROM json_each(?))`。値の配列を JSON 1つでバインドする。
 * D1 のバインド上限（100）に件数が影響しないよう、ID の列挙には `inArray` の代わりにこれを使う。
 *
 * @example
 * db.select().from(endpoints).where(inJsonArray(endpoints.id, [1, 2, 3]));
 */
export function inJsonArray(column: SQLWrapper, values: readonly (number | string)[]): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;
}

/**
 * JSON 配列の列が値を含むか。
 *
 * @example
 * db.select().from(perspectives).where(jsonArrayContains(perspectives.attributeIds, 1));
 */
export function jsonArrayContains(column: SQLWrapper, value: number | string): SQL {
  return sql`EXISTS (SELECT 1 FROM json_each(${column}) WHERE value = ${value})`;
}

/**
 * JSON 配列の列が values のどれかを含むか。
 *
 * @example
 * db.select().from(perspectives).where(jsonArrayContainsAny(perspectives.attributeIds, [1, 2]));
 */
export function jsonArrayContainsAny(
  column: SQLWrapper,
  values: readonly (number | string)[],
): SQL {
  return sql`EXISTS (SELECT 1 FROM json_each(${column}) WHERE ${inJsonArray(sql`value`, values)})`;
}
