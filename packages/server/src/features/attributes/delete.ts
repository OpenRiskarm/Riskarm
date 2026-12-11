import { ATTRIBUTE_NOT_FOUND, type BulkDeleteResponse, bulkIdsSchema } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { attributes, domains, findingTemplates, perspectives } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { sortedIds } from "../../shared/bulk-soft-delete";
import { inJsonArray, jsonArrayContainsAny } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { recordRevision } from "../revisions/record";
import { attributeIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];

type AttributedTable = SQLiteTable & { attributeIds: SQLiteColumn };

/** 行の attribute_ids から ids を除いた値 */
const withoutAttributes = (table: AttributedTable, ids: readonly number[]) =>
  sql`(SELECT json_group_array(value) FROM json_each(${table.attributeIds}) WHERE NOT ${inJsonArray(sql`value`, ids)})`;

/**
 * 診断観点の行から ids を除く。updated_at は変えない（属性の削除は、利用者による診断観点の編集に数えない）。
 * drizzle の update は $onUpdate で updated_at を書き換えるため、SET 句は SQL で書く。
 * shortcut: json_each の EXISTS は索引を使えず 3 つの表の全行を読む。D1 の課金が問題になれば中間テーブルにする
 */
const removeFromPerspectives = (db: Db, ids: readonly number[]) =>
  db.run(
    sql`UPDATE ${perspectives} SET attribute_ids = ${withoutAttributes(perspectives, ids)}, version = version + 1 WHERE ${jsonArrayContainsAny(perspectives.attributeIds, ids)}`,
  );

/**
 * 更新履歴を残すテンプレート・ドメインの行から ids を除く。属性を外すのもその行の変更なので、バージョンを上げて更新履歴に残す。
 * どちらの表にも updated_at は無いので drizzle の update を使う（batch に渡すまで実行されない）
 * shortcut: 記録と更新で同じ条件を使うので、上の全行の読み込みが表ごとに 2 回になる。中間テーブルにするときに 1 回にする
 */
const removeFromRevisioned = (
  db: Db,
  entity: "template" | "domain",
  table: typeof findingTemplates | typeof domains,
  ids: readonly number[],
  userId: number,
) => {
  const where = jsonArrayContainsAny(table.attributeIds, ids);
  return [
    recordRevision(db, {
      entity,
      where,
      next: { attributeIds: withoutAttributes(table, ids) },
      userId,
      now: new Date().toISOString(),
    }),
    db
      .update(table)
      .set({ attributeIds: withoutAttributes(table, ids), version: sql`${table.version} + 1` })
      .where(where),
  ] as const;
};

/**
 * 属性を物理削除し、使っている診断観点・テンプレート・ドメインから外す文を 1 つの batch で実行する。
 * 削除した属性の id を返す。読む行数は属性の数によらず、3 つの表の全行の読み込みが一定の回数になる
 */
async function deleteAttributes(db: Db, ids: readonly number[], userId: number) {
  const [deleted] = await runBatch(db, [
    db.delete(attributes).where(inJsonArray(attributes.id, ids)).returning({ id: attributes.id }),
    ...removeFromRevisioned(db, "template", findingTemplates, ids, userId),
    ...removeFromRevisioned(db, "domain", domains, ids, userId),
    removeFromPerspectives(db, ids),
  ]);
  return deleted;
}

export const deleteAttributeHandler = factory.createHandlers(
  zValidator("param", attributeIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const deleted = await deleteAttributes(c.get("db"), [id], authenticatedUser(c).id);
    if (deleted.length === 0) {
      return c.json({ error: ATTRIBUTE_NOT_FOUND }, 404);
    }
    return c.json({ success: true, id }, 200);
  },
);

/** 属性の一括削除（管理者用、adminRequired の後に置く）。存在しない id は除き、削除した id を昇順で返す */
export const bulkDeleteAttributesHandler = factory.createHandlers(
  zValidator("json", bulkIdsSchema),
  async (c) => {
    const { ids } = c.req.valid("json");
    const deleted = await deleteAttributes(c.get("db"), ids, authenticatedUser(c).id);
    return c.json<BulkDeleteResponse>({ deletedIds: sortedIds(deleted) }, 200);
  },
);
