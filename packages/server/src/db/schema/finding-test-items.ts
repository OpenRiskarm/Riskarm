import { index, integer, primaryKey, sqliteTable } from "drizzle-orm/sqlite-core";
import { findings } from "./findings";
import { testItems } from "./test-items";

/** Finding に紐づけた診断項目。どちらも同じドメインのもの（作成・更新時に検証する） */
export const findingTestItems = sqliteTable(
  "finding_test_items",
  {
    findingId: integer("finding_id")
      .notNull()
      .references(() => findings.id, { onDelete: "cascade" }),
    testItemId: integer("test_item_id")
      .notNull()
      .references(() => testItems.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.findingId, table.testItemId] }),
    // 診断項目の詳細で関連 Finding を引く
    index("finding_test_items_test_item_id_idx").on(table.testItemId),
  ],
);
