import { reportLayoutValues, type StoredReportSection, todayInTokyo } from "@riskarm/shared";
import { relations } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { attributeIdsColumn } from "./attributes";
import { findings } from "./findings";

export const domains = sqliteTable(
  "domains",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    url: text("url").notNull().default(""),
    startDate: text("start_date").notNull().$defaultFn(todayInTokyo),
    endDate: text("end_date").notNull().$defaultFn(todayInTokyo),
    surveyItems: text("survey_items", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .$defaultFn(() => []),
    attributeIds: attributeIdsColumn(),
    reportLayout: text("report_layout", { enum: reportLayoutValues }).notNull().default("standard"),
    /** null ならシステム設定の作成者を使う */
    reportAuthor: text("report_author"),
    /** null なら既定の構成（DEFAULT_REPORT_SECTIONS） */
    reportSections: text("report_sections", { mode: "json" }).$type<StoredReportSection[]>(),
    /** 報告書の設定（layout・author・sections）の楽観ロック。ドメインの他の項目の更新では進めない */
    reportConfigVersion: integer("report_config_version").notNull().default(1),
    /** 更新履歴のバージョン。基本情報・報告書の設定・削除と復元のたびに上げるだけで、楽観ロックには使わない */
    version: integer("version").notNull().default(1),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
    deletedAt: text("deleted_at"),
  },
  (table) => [index("domains_deleted_created_at_idx").on(table.deleted, table.createdAt)],
);

export const domainsRelations = relations(domains, ({ many }) => ({
  findings: many(findings),
}));

export type Domain = typeof domains.$inferSelect;
