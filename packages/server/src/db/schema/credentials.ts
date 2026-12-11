import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { domainRoles } from "./authz";
import { domains } from "./domains";
import { users } from "./users";

/** 診断に使うアカウント。一時的なものもあるので、認可のロールとは別に持つ */
export const domainCredentials = sqliteTable(
  "domain_credentials",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    /**
     * 同じドメインのロール。作成・更新時に検証する。
     * ロールは論理削除なので、物理削除はドメインごとの削除だけ（NO ACTION の理由は finding_locations.endpoint_id と同じ）
     */
    roleId: integer("role_id").references(() => domainRoles.id),
    username: text("username").notNull(),
    password: text("password").notNull(),
    note: text("note").notNull().default(""),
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
    index("domain_credentials_domain_id_idx").on(table.domainId),
    // ドメインの物理削除で domain_roles が消えるときの外部キーの確認
    index("domain_credentials_role_id_idx").on(table.roleId),
  ],
);

/** アカウントを使う Riskarm のユーザー */
export const domainCredentialUsers = sqliteTable(
  "domain_credential_users",
  {
    credentialId: integer("credential_id")
      .notNull()
      .references(() => domainCredentials.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.credentialId, table.userId] }),
    // ユーザーの削除で CASCADE する行を、表全体を読まずに探す
    index("domain_credential_users_user_id_idx").on(table.userId),
  ],
);
