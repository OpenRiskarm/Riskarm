import { feasibilityValues, riskLevelValues, severityValues } from "@riskarm/shared";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { attributeIdsColumn } from "./attributes";
import { referencesColumn } from "./references-column";

export const findingTemplates = sqliteTable("finding_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  severity: text("severity", { enum: severityValues }).notNull().default("その他"),
  feasibility: text("feasibility", { enum: feasibilityValues }).notNull().default("不可"),
  riskLevel: text("risk_level", { enum: riskLevelValues }).notNull().default("その他"),
  severityReason: text("severity_reason").notNull().default(""),
  feasibilityReason: text("feasibility_reason").notNull().default(""),
  description: text("description").notNull().default(""),
  reproductionSteps: text("reproduction_steps", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .$defaultFn(() => [""]),
  solutions: text("solutions").notNull().default(""),
  otherRemarks: text("other_remarks").notNull().default(""),
  references: referencesColumn("finding_templates"),
  notFound: integer("not_found", { mode: "boolean" }).notNull().default(false),
  /** テンプレートの選択で分類ごとにまとめるための分類。値は診断観点の分類に合わせる */
  category: text("category").notNull().default(""),
  attributeIds: attributeIdsColumn(),
  /** 更新履歴のバージョン。更新のたびに上げるだけで、楽観ロックには使わない */
  version: integer("version").notNull().default(1),
  deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
  deletedAt: text("deleted_at"),
});

export type FindingTemplate = typeof findingTemplates.$inferSelect;
