import { testProgressValues, testResultValues } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { domains } from "./domains";
import { endpoints } from "./endpoints";
import { flows } from "./flows";
import { perspectives } from "./perspectives";
import { users } from "./users";

/** 診断項目 = エンドポイントか遷移フローのどちらか一方 × 診断観点 */
export const testItems = sqliteTable(
  "test_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** 対象（endpoints か flows）の domain_id と同じ値。作成時（追加）に対象と突き合わせて入れる */
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    endpointId: integer("endpoint_id").references(() => endpoints.id, { onDelete: "cascade" }),
    flowId: integer("flow_id").references(() => flows.id, { onDelete: "cascade" }),
    perspectiveId: integer("perspective_id")
      .notNull()
      .references(() => perspectives.id, { onDelete: "restrict" }),
    progress: text("progress", { enum: testProgressValues }).notNull().default("NOT_STARTED"),
    result: text("result", { enum: testResultValues }).notNull().default("UNDETERMINED"),
    assigneeUserId: integer("assignee_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    note: text("note").notNull().default(""),
    /** note の楽観ロック用 */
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
    // 削除済みの行も含めて一意にする。削除した組み合わせは作り直さず復元で戻す。
    // 部分索引にして、もう一方の対象の項目の作成で索引へ書き込まない（D1 は書き込んだ行で課金する）
    uniqueIndex("test_items_endpoint_perspective_uq")
      .on(table.endpointId, table.perspectiveId)
      .where(sql`${table.endpointId} IS NOT NULL`),
    uniqueIndex("test_items_flow_perspective_uq")
      .on(table.flowId, table.perspectiveId)
      .where(sql`${table.flowId} IS NOT NULL`),
    // 末尾の perspective_id は、診断項目のタブで診断観点を指定したときにドメインの全項目を読まないため
    index("test_items_domain_id_deleted_perspective_id_idx").on(
      table.domainId,
      table.deleted,
      table.perspectiveId,
    ),
    index("test_items_assignee_user_id_deleted_idx").on(table.assigneeUserId, table.deleted),
    check(
      "test_items_target_check",
      sql`(${table.endpointId} IS NULL) <> (${table.flowId} IS NULL)`,
    ),
  ],
);

export type TestItem = typeof testItems.$inferSelect;
