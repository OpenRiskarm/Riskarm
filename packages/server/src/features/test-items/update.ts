import { type TestItemResponse, updateTestItemSchema, VERSION_CONFLICT } from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, endpoints, flows, testItems } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { isConstraintError } from "../../shared/db-errors";
import { zValidator } from "../../shared/validator";
import { hasActiveDomain, hasActiveTarget, isVisibleTo } from "./query";
import { ASSIGNEE_NOT_FOUND, TEST_ITEM_NOT_FOUND, testItemIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

async function findVisibility(db: AppEnv["Variables"]["db"], id: number) {
  const [row] = await db
    .select({
      deleted: testItems.deleted,
      endpoint: { deleted: endpoints.deleted },
      flow: { deleted: flows.deleted },
      domain: { deleted: domains.deleted },
    })
    .from(testItems)
    .leftJoin(endpoints, eq(testItems.endpointId, endpoints.id))
    .leftJoin(flows, eq(testItems.flowId, flows.id))
    .innerJoin(domains, eq(testItems.domainId, domains.id))
    .where(eq(testItems.id, id));
  return row;
}

export const updateTestItemHandler = factory.createHandlers(
  zValidator("param", testItemIdParamSchema),
  zValidator("json", updateTestItemSchema),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const { version, ...changes } = c.req.valid("json");

    const existing = await findVisibility(db, id);
    if (!existing || !isVisibleTo(existing, user)) {
      return c.json({ error: TEST_ITEM_NOT_FOUND }, 404);
    }

    // progress / result / 担当は後勝ち。note を含むときだけ version 一致を条件にし、version を進める。
    // 一般ユーザーは、取得後に項目・対象・ドメインが論理削除された場合も更新できないようにする。
    const editsNote = changes.note !== undefined && version !== undefined;
    const conditions = [eq(testItems.id, id)];
    if (editsNote) conditions.push(eq(testItems.version, version));
    if (!user.isAdmin) {
      conditions.push(eq(testItems.deleted, false), hasActiveTarget, hasActiveDomain);
    }

    let updated: TestItemResponse | undefined;
    try {
      [updated] = await db
        .update(testItems)
        .set({
          ...changes,
          ...(editsNote && { version: sql`${testItems.version} + 1` }),
          updatedAt: new Date().toISOString(),
        })
        .where(and(...conditions))
        .returning();
    } catch (err) {
      if (isConstraintError(err, "foreignKey")) {
        return c.json({ error: ASSIGNEE_NOT_FOUND }, 400);
      }
      throw err;
    }

    if (updated) {
      return c.json<TestItemResponse>(updated, 200);
    }
    // 更新されなかった理由が version の不一致か、取得後の削除かを読み直して分ける
    const current = editsNote ? await findVisibility(db, id) : undefined;
    if (current && isVisibleTo(current, user)) {
      return c.json(VERSION_CONFLICT, 409);
    }
    return c.json({ error: TEST_ITEM_NOT_FOUND }, 404);
  },
);
