import { bulkUpdateTestItemsSchema, type TestItemBulkUpdateResponse } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { testItems } from "../../db/schema";
import { isConstraintError } from "../../shared/db-errors";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { hasActiveTarget } from "./query";
import { ASSIGNEE_NOT_FOUND, domainTestItemParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 選んだ診断項目の進捗・結果・担当をまとめて変える。別ドメインと削除済みの項目は更新しない（管理者も同じ） */
export const bulkUpdateTestItemsHandler = factory.createHandlers(
  zValidator("param", domainTestItemParamSchema),
  zValidator("json", bulkUpdateTestItemsSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { testItemIds, ...fields } = c.req.valid("json");

    if (!(await findActiveDomain(db, domainId))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    let updated: { id: number }[];
    try {
      updated = await db
        .update(testItems)
        .set({ ...fields, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(testItems.domainId, domainId),
            eq(testItems.deleted, false),
            inJsonArray(testItems.id, testItemIds),
            // 一覧とマトリクスに出ない（削除済みの対象の）項目は変えない
            hasActiveTarget,
          ),
        )
        .returning({ id: testItems.id });
    } catch (err) {
      if (isConstraintError(err, "foreignKey")) {
        return c.json({ error: ASSIGNEE_NOT_FOUND }, 400);
      }
      throw err;
    }

    const updatedIds = updated.map((row) => row.id).sort((a, b) => a - b);
    return c.json<TestItemBulkUpdateResponse>({ updatedIds }, 200);
  },
);
