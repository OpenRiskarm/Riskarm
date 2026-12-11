import {
  listDomainTestItemsQuerySchema,
  listUserTestItemsQuerySchema,
  type TestItemListResponse,
} from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { users } from "../../db/schema";
import { authenticatedUser, deletedListAdminOnly } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { USER_NOT_FOUND } from "../users/schema";
import { listTestItems } from "./list-items";
import { domainTestItemParamSchema, testItemIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const listDomainTestItemsHandler = factory.createHandlers(
  zValidator("param", domainTestItemParamSchema),
  zValidator("query", listDomainTestItemsQuerySchema),
  deletedListAdminOnly("診断項目"),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { domainId } = c.req.valid("param");
    const query = c.req.valid("query");

    const domain = await findReadableDomain(db, domainId, user);
    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    // 削除済みエンドポイントの項目は、エンドポイントの復元で一覧に戻る
    const page = await listTestItems(db, query, {
      domain: { id: domain.id, name: domain.name, deleted: domain.deleted },
      deletedOnly: query.deleted === "only",
    });
    return c.json<TestItemListResponse>(page, 200);
  },
);

/** 担当診断項目の一覧。本人と管理者だけが見られる */
export const listUserTestItemsHandler = factory.createHandlers(
  zValidator("param", testItemIdParamSchema),
  zValidator("query", listUserTestItemsQuerySchema),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { id: userId } = c.req.valid("param");

    if (user.id !== userId && !user.isAdmin) {
      return c.json({ error: "他のユーザーの担当診断項目は管理者だけが閲覧できます" }, 403);
    }
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
    if (!target) {
      return c.json({ error: USER_NOT_FOUND }, 404);
    }

    // 削除済みドメインの項目は管理者にだけ見せる（担当 Finding の一覧と同じ）
    const page = await listTestItems(db, c.req.valid("query"), {
      assigneeUserId: userId,
      includeDeletedDomains: user.isAdmin,
    });
    return c.json<TestItemListResponse>(page, 200);
  },
);
