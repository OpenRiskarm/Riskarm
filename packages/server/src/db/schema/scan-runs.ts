import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { domains } from "./domains";
import { endpoints } from "./endpoints";
import { users } from "./users";

/** スキャナなどのツールを1回実行した記録。ツールは固定せず自由入力にする */
export const scanRuns = sqliteTable(
  "scan_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    command: text("command").notNull().default(""),
    note: text("note").notNull().default(""),
    executedAt: text("executed_at").notNull(),
    createdByUserId: integer("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(1),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString())
      .$onUpdate(() => new Date().toISOString()),
  },
  (table) => [
    index("scan_runs_domain_id_executed_at_idx").on(table.domainId, table.executedAt),
    // ユーザーの削除で SET NULL する行を、表全体を読まずに探す
    index("scan_runs_created_by_user_id_idx").on(table.createdByUserId),
  ],
);

/** 実行結果のファイル。本体は R2 の storage_key に置く */
export const scanRunFiles = sqliteTable(
  "scan_run_files",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    scanRunId: integer("scan_run_id")
      .notNull()
      .references(() => scanRuns.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    filename: text("filename").notNull(),
    size: integer("size").notNull(),
    contentType: text("content_type").notNull(),
    /** 添付した人。記録の作成者でなくても、自分が添付したファイルは削除できる */
    uploadedByUserId: integer("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    index("scan_run_files_scan_run_id_idx").on(table.scanRunId),
    index("scan_run_files_uploaded_by_user_id_idx").on(table.uploadedByUserId),
  ],
);

export const scanRunEndpoints = sqliteTable(
  "scan_run_endpoints",
  {
    scanRunId: integer("scan_run_id")
      .notNull()
      .references(() => scanRuns.id, { onDelete: "cascade" }),
    /** finding_locations.endpoint_id と同じ理由で NO ACTION（既定）にする */
    endpointId: integer("endpoint_id")
      .notNull()
      .references(() => endpoints.id),
  },
  (table) => [
    primaryKey({ columns: [table.scanRunId, table.endpointId] }),
    index("scan_run_endpoints_endpoint_id_idx").on(table.endpointId),
  ],
);
