import {
  feasibilityValues,
  findingStatusValues,
  riskLevelValues,
  severityValues,
} from "@riskarm/shared";
import { relations } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { domains } from "./domains";
import { referencesColumn } from "./references-column";
import { users } from "./users";

export const findings = sqliteTable(
  "findings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    assignedUserId: integer("assigned_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerUserId: integer("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: text("status", { enum: findingStatusValues }).notNull().default("NOT_STARTED"),
    notFound: integer("not_found", { mode: "boolean" }).notNull().default(false),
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
    references: referencesColumn("findings"),
    version: integer("version").notNull().default(1),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString())
      .$onUpdate(() => new Date().toISOString()),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
    deletedAt: text("deleted_at"),
    // 物理的な perspective_id 列は 0012 で使わなくなったが残している（理由は 0012 のコメント）
  },
  (table) => [
    index("findings_domain_id_deleted_idx").on(table.domainId, table.deleted),
    index("findings_assigned_user_id_deleted_idx").on(table.assignedUserId, table.deleted),
    index("findings_reviewer_user_id_deleted_idx").on(table.reviewerUserId, table.deleted),
    index("findings_deleted_idx").on(table.deleted),
  ],
);

export const findingsRelations = relations(findings, ({ one }) => ({
  domain: one(domains, {
    fields: [findings.domainId],
    references: [domains.id],
  }),
  assignedUser: one(users, {
    fields: [findings.assignedUserId],
    references: [users.id],
    relationName: "assignedUser",
  }),
  reviewerUser: one(users, {
    fields: [findings.reviewerUserId],
    references: [users.id],
    relationName: "reviewerUser",
  }),
}));

export type Finding = typeof findings.$inferSelect;
