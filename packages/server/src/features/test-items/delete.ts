import type { TestItemResponse } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { testItems } from "../../db/schema";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { TEST_ITEM_NOT_FOUND, testItemIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

const setDeleted = (deleted: boolean) =>
  factory.createHandlers(zValidator("param", testItemIdParamSchema), async (c) => {
    const { id } = c.req.valid("param");

    // findings と同じく冪等。存在しない場合のみ 404。
    // 対象と診断観点の一意索引は削除済みの行も含むため、復元が他の行と衝突することはない
    const [row] = await c
      .get("db")
      .update(testItems)
      .set(softDeleteSet(testItems, deleted))
      .where(eq(testItems.id, id))
      .returning();

    if (!row) {
      return c.json({ error: TEST_ITEM_NOT_FOUND }, 404);
    }
    return c.json<TestItemResponse>(row, 200);
  });

export const deleteTestItemHandler = setDeleted(true);
export const restoreTestItemHandler = setDeleted(false);
