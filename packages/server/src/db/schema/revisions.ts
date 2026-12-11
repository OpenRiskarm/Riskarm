import { revisionEntityValues } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { users } from "./users";

/**
 * Finding・テンプレート・ドメインの更新履歴。最新版は各表そのもので、1 行はバージョン version から次のバージョンへの変更 1 件。
 * data は変わった項目の変更前の値（full の行はバージョン version の全項目）。組み立て方は features/revisions/load.ts。
 * 容量の確認: SELECT entity_type, COUNT(*), SUM(LENGTH(CAST(data AS BLOB))) FROM revisions GROUP BY entity_type
 */
export const revisions = sqliteTable(
  "revisions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entityType: text("entity_type", { enum: revisionEntityValues }).notNull(),
    /** 対象の表が entity_type で変わるので外部キーは付けない */
    entityId: integer("entity_id").notNull(),
    version: integer("version").notNull(),
    full: integer("full", { mode: "boolean" }).notNull(),
    data: text("data", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
    changedFields: text("changed_fields", { mode: "json" }).$type<string[]>().notNull(),
    /** 次のバージョンを作ったユーザー */
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    /** 次のバージョンを作った日時 */
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("revisions_entity_version_unique").on(
      table.entityType,
      table.entityId,
      table.version,
    ),
    // バージョンを組み立てるとき、指定のバージョン以上で最も小さい full の行を 1 行で見つける
    index("revisions_entity_full_version_idx")
      .on(table.entityType, table.entityId, table.version)
      .where(sql`${table.full} = 1`),
    // ユーザーの削除で SET NULL する行を、表全体を読まずに探す
    index("revisions_user_id_idx").on(table.userId),
  ],
);

export type Revision = typeof revisions.$inferSelect;
