import type { TestItemDetailResponse } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { findTestItemDetail, isVisibleTo } from "./query";
import { TEST_ITEM_NOT_FOUND, testItemIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getTestItemHandler = factory.createHandlers(
  zValidator("param", testItemIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const detail = await findTestItemDetail(c.get("db"), id);

    if (!detail || !isVisibleTo(detail, authenticatedUser(c))) {
      return c.json({ error: TEST_ITEM_NOT_FOUND }, 404);
    }
    return c.json<TestItemDetailResponse>(detail, 200);
  },
);
