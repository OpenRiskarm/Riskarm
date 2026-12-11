import type { AttributeUsage } from "@riskarm/shared";
import { eq, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, findingTemplates, perspectives } from "../../db/schema";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];

const countByAttribute = (
  db: Db,
  table: SQLiteTable & { attributeIds: SQLiteColumn },
  deleted?: SQLiteColumn,
) => {
  const ids = sql<number>`attribute.value`;
  return db
    .select({ id: ids, count: sql<number>`count(*)` })
    .from(sql`${table}, json_each(${table.attributeIds}) AS attribute`)
    .where(deleted && eq(deleted, false))
    .groupBy(ids);
};

/**
 * 属性ごとに使っている診断観点・テンプレート・ドメインの件数を返す。使われていない属性は含めない。
 * shortcut: 3 つの表の全行を読む。属性の管理画面だけが呼ぶので、フォームが使う一覧には含めない
 */
export const attributeUsageHandler = factory.createHandlers(async (c) => {
  const db = c.get("db");
  const [perspectiveCounts, templateCounts, domainCounts] = await Promise.all([
    countByAttribute(db, perspectives, perspectives.deleted),
    countByAttribute(db, findingTemplates, findingTemplates.deleted),
    countByAttribute(db, domains, domains.deleted),
  ]);
  const usage: AttributeUsage = {};
  const add = (rows: { id: number; count: number }[], key: keyof AttributeUsage[number]) => {
    for (const { id, count } of rows) {
      usage[id] ??= { perspectives: 0, templates: 0, domains: 0 };
      usage[id][key] = count;
    }
  };
  add(perspectiveCounts, "perspectives");
  add(templateCounts, "templates");
  add(domainCounts, "domains");
  return c.json(usage, 200);
});
