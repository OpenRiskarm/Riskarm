import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./users";

/** CLI などのクライアントが使う個人用トークン。平文は保存せず SHA-256 のハッシュだけを持つ */
export const apiTokens = sqliteTable(
  "api_tokens",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** 所有者が管理者である間、管理者として扱う。所有者を管理者から外すときに false に戻す */
    admin: integer("admin", { mode: "boolean" }).notNull().default(false),
    /** GET と HEAD だけを許す */
    readOnly: integer("read_only", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    expiresAt: text("expires_at").notNull(),
  },
  (table) => [index("api_tokens_user_id_idx").on(table.userId)],
);
