import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { domains } from "./domains";

/**
 * 同期の API が返す種類ごとの、変更の回数。同期 CLI は、数が変わった種類だけを読み直す。
 * 数はトリガー（マイグレーション 0022）が増やす。書き込みを増やさないよう、
 * トリガーは seen = 1 の行だけを更新し、同期の API が数を読むときに seen を 1 に戻す
 * （誰かが読んだ後の最初の変更だけが書き込みになる）
 */
export const syncStamps = sqliteTable("sync_stamps", {
  kind: text("kind").primaryKey(),
  n: integer("n").notNull().default(0),
  seen: integer("seen", { mode: "boolean" }).notNull().default(true),
});

/**
 * 診断項目の、ドメインごとの変更の回数。同期 CLI は、数が変わったドメインの診断項目だけを読み直す。
 * 数と seen の扱いは sync_stamps と同じ（トリガーはマイグレーション 0029）
 */
export const syncTestItemStamps = sqliteTable("sync_test_item_stamps", {
  domainId: integer("domain_id")
    .primaryKey()
    .references(() => domains.id, { onDelete: "cascade" }),
  n: integer("n").notNull().default(0),
  seen: integer("seen", { mode: "boolean" }).notNull().default(true),
});
