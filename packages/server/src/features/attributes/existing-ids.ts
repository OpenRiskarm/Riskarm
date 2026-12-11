import { type SQL, sql } from "drizzle-orm";

/**
 * 保存する attribute_ids の値を、存在する属性の id だけに限定する SQL の式にする。
 * 削除前に開いたフォームや下書きから削除済みの id が送られると、その項目は共通と判定されず、
 * どのドメインにも該当しなくなるため除く。INSERT/UPDATE の同じ文の中で解決するので、
 * 確認と保存の間に削除された属性も残らない。送った順を保ち、主キーで引くため読む行数は送った id の数になる。
 * 省略（undefined）なら undefined を返し、update では列を変えない。
 */
export function existingAttributeIdsSql<T extends number[] | undefined>(
  ids: T,
): T extends number[] ? SQL : undefined {
  if (ids === undefined) return undefined as never;
  return sql`(SELECT json_group_array(value) FROM json_each(${JSON.stringify(ids)}) WHERE value IN (SELECT id FROM attributes))` as never;
}
