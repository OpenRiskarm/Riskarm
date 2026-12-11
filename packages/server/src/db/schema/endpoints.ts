import { type EndpointParameter, endpointSourceValues } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { domains } from "./domains";
import { users } from "./users";

export const endpoints = sqliteTable(
  "endpoints",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    /** 正規化済みのオリジン。空文字はドメインの URL を使う */
    origin: text("origin").notNull().default(""),
    method: text("method").notNull(),
    /** normalizeEndpointPath で正規化したパス */
    path: text("path").notNull(),
    description: text("description").notNull().default(""),
    parameters: text("parameters", { mode: "json" })
      .$type<EndpointParameter[]>()
      .notNull()
      .$defaultFn(() => []),
    source: text("source", { enum: endpointSourceValues }).notNull().default("manual"),
    assigneeUserId: integer("assignee_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(1),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
    deletedAt: text("deleted_at"),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString())
      .$onUpdate(() => new Date().toISOString()),
  },
  (table) => [
    // 削除済みの行は重複判定から除く。同じキーで登録し直してから旧行を復元すると 409 になる
    uniqueIndex("endpoints_domain_origin_method_path_active_uq")
      .on(table.domainId, table.origin, table.method, table.path)
      .where(sql`${table.deleted} = 0`),
    index("endpoints_domain_id_deleted_idx").on(table.domainId, table.deleted),
    // ユーザー削除の SET NULL 用。未割当の行は索引に書き込まない（D1 は書き込みで課金される）
    index("endpoints_assignee_user_id_idx")
      .on(table.assigneeUserId)
      .where(sql`${table.assigneeUserId} IS NOT NULL`),
  ],
);

export type Endpoint = typeof endpoints.$inferSelect;
