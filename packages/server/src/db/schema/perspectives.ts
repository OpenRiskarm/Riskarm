import { perspectiveTargetValues } from "@riskarm/shared";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { attributeIdsColumn } from "./attributes";
import { domains } from "./domains";
import { findingTemplates } from "./finding-templates";
import { referencesColumn } from "./references-column";

/** 診断観点マスタ。診断項目はエンドポイントと診断観点の組み合わせで作る */
export const perspectives = sqliteTable(
  "perspectives",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    category: text("category").notNull().default(""),
    /** 診断観点（何を確認するか） */
    description: text("description").notNull().default(""),
    /** 確認方法 */
    procedure: text("procedure").notNull().default(""),
    /** 対策方法 */
    remediation: text("remediation").notNull().default(""),
    references: referencesColumn("perspectives"),
    /** 診断項目の対象。作成後は変えない */
    target: text("target", { enum: perspectiveTargetValues }).notNull().default("ENDPOINT"),
    /** 空配列は全メソッドに適用する。target が ENDPOINT のときだけ使う */
    appliesToMethods: text("applies_to_methods", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .$defaultFn(() => []),
    attributeIds: attributeIdsColumn(),
    /** 「脆弱性あり」から Finding を作成するときに使うテンプレート */
    defaultTemplateId: integer("default_template_id").references(() => findingTemplates.id, {
      onDelete: "set null",
    }),
    /** null はすべてのドメインで使える（グローバル）。値があればそのドメインの診断項目だけに使える。作成後は変えない */
    domainId: integer("domain_id").references(() => domains.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
    deletedAt: text("deleted_at"),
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
  (table) => [
    index("perspectives_deleted_sort_order_idx").on(table.deleted, table.sortOrder),
    index("perspectives_domain_id_deleted_sort_order_idx").on(
      table.domainId,
      table.deleted,
      table.sortOrder,
    ),
  ],
);

export type Perspective = typeof perspectives.$inferSelect;
