import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { domainRoles } from "./authz";
import { domains } from "./domains";
import { endpoints } from "./endpoints";
import { findings } from "./findings";

/** 遷移フロー。購入やパスワード再設定のような多段の処理を、順序付きのステップで持つ */
export const flows = sqliteTable(
  "flows",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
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
  (table) => [index("flows_domain_id_deleted_idx").on(table.domainId, table.deleted)],
);

/** 遷移フローのステップ。並びは sortOrder */
export const flowSteps = sqliteTable(
  "flow_steps",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    flowId: integer("flow_id")
      .notNull()
      .references(() => flows.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull(),
    content: text("content").notNull().default(""),
    /**
     * 同じドメインのエンドポイント。作成・更新時に検証する。メールの受信のようにリクエストの無いステップは null。
     * NO ACTION の理由は finding_locations.endpoint_id と同じ
     */
    endpointId: integer("endpoint_id").references(() => endpoints.id),
    /** 同じドメインのロール。NO ACTION の理由は finding_locations.role_id と同じ */
    roleId: integer("role_id").references(() => domainRoles.id),
  },
  (table) => [
    index("flow_steps_flow_id_sort_order_idx").on(table.flowId, table.sortOrder),
    // ドメインの物理削除で endpoints と domain_roles が消えるときの外部キーの確認
    index("flow_steps_endpoint_id_idx").on(table.endpointId),
    index("flow_steps_role_id_idx").on(table.roleId),
  ],
);

/** Finding に紐づけた遷移フロー。どちらも同じドメインのもの（作成・更新時に検証する） */
export const findingFlows = sqliteTable(
  "finding_flows",
  {
    findingId: integer("finding_id")
      .notNull()
      .references(() => findings.id, { onDelete: "cascade" }),
    /** 遷移フローは論理削除なので、物理削除はドメインごとの削除だけ（NO ACTION の理由は finding_locations.endpoint_id と同じ） */
    flowId: integer("flow_id")
      .notNull()
      .references(() => flows.id),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.findingId, table.flowId] }),
    // ドメインの物理削除で flows が消えるときの外部キーの確認と、フローに紐づく Finding の取得
    index("finding_flows_flow_id_idx").on(table.flowId),
  ],
);
