import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** 診断観点・テンプレート・ドメインに付ける属性（AWS、LLM など）。各表は id を attribute_ids の JSON 配列で持つ */
export const attributes = sqliteTable(
  "attributes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    // 同期 CLI の楽観ロック。画面は送らない（送られたときだけ一致を確かめる）
    version: integer("version").notNull().default(1),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString())
      .$onUpdate(() => new Date().toISOString()),
  },
  // 「AWS」と「aws」を同じ名前として扱う。NOCASE が区別しないのは ASCII の大文字・小文字だけ
  (table) => [uniqueIndex("attributes_name_unique").on(sql`${table.name} COLLATE NOCASE`)],
);

export type Attribute = typeof attributes.$inferSelect;

/**
 * 属性の id の JSON 配列。空配列の項目は共通としてどのドメインにも該当する。
 * 既定値は SQL に持たせる。$defaultFn では ALTER TABLE ADD ... NOT NULL に既定値が付かず、行のある表で失敗する
 */
export const attributeIdsColumn = () =>
  text("attribute_ids", { mode: "json" }).$type<number[]>().notNull().default(sql`'[]'`);
