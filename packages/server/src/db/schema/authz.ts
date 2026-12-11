import { authzActualValues, authzExpectationValues, authzTargetValues } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { domains } from "./domains";
import { endpoints } from "./endpoints";

/** 認可マトリクスの列になる、ドメインごとのロール */
export const domainRoles = sqliteTable(
  "domain_roles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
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
    uniqueIndex("domain_roles_domain_name_active_uq")
      .on(table.domainId, table.name)
      .where(sql`${table.deleted} = 0`),
    // 一覧（有効・削除済み）と作成時の末尾の sortOrder の採番。部分インデックスは deleted = 0 の条件でしか使えない
    index("domain_roles_domain_id_deleted_sort_order_idx").on(
      table.domainId,
      table.deleted,
      table.sortOrder,
    ),
  ],
);

export type DomainRole = typeof domainRoles.$inferSelect;

/**
 * ロール × エンドポイント × 対象の期待と結果。行が無い組み合わせは期待未設定・未確認。
 * OTHER の行は分割したエンドポイントだけに書き込む。分割を解除しても残し、表示しないだけにする
 */
export const authzCells = sqliteTable(
  "authz_cells",
  {
    endpointId: integer("endpoint_id")
      .notNull()
      .references(() => endpoints.id, { onDelete: "cascade" }),
    roleId: integer("role_id")
      .notNull()
      .references(() => domainRoles.id, { onDelete: "cascade" }),
    target: text("target", { enum: authzTargetValues }).notNull().default("OWN"),
    expected: text("expected", { enum: authzExpectationValues }),
    actual: text("actual", { enum: authzActualValues }).notNull().default("UNVERIFIED"),
    note: text("note").notNull().default(""),
    // 同期 CLI の楽観ロック。画面は送らない（送られたときだけ一致を確かめる）
    version: integer("version").notNull().default(1),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString())
      .$onUpdate(() => new Date().toISOString()),
  },
  (table) => [primaryKey({ columns: [table.endpointId, table.roleId, table.target] })],
);

export type AuthzCell = typeof authzCells.$inferSelect;

/**
 * 認可マトリクスで、自分のデータと他の利用者のデータの行に分けたエンドポイント。
 * endpoints の列にすると、認可の操作でエンドポイントの version と updatedAt が変わるので別に持つ
 */
export const authzSplitEndpoints = sqliteTable("authz_split_endpoints", {
  endpointId: integer("endpoint_id")
    .primaryKey()
    .references(() => endpoints.id, { onDelete: "cascade" }),
});
