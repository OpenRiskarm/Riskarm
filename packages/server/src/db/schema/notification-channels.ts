import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * 通知チャネル。type ごとの設定は config(JSON) に持ち、検証は各アダプタの configSchema に任せる
 * （Slack やメールを追加してもスキーマを変えずに済む）。
 */
export const notificationChannels = sqliteTable("notification_channels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** アダプタの識別子 (例: "discord") */
  type: text("type").notNull(),
  /** チャネル固有設定。Discord なら { "webhookUrl": "..." } */
  config: text("config", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});

export type NotificationChannel = typeof notificationChannels.$inferSelect;
