import {
  ENDPOINT_CONFLICT,
  type EndpointUpdateResponse,
  toStoredOrigin,
  updateEndpointSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { endpoints, testItems } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { isConstraintError } from "../../shared/db-errors";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND } from "../domains/query";
import { ASSIGNEE_NOT_FOUND } from "../test-items/schema";
import { DUPLICATE_ENDPOINT, ENDPOINT_NOT_FOUND, findEndpointDetail, isVisibleTo } from "./query";
import { endpointIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const updateEndpointHandler = factory.createHandlers(
  zValidator("param", endpointIdParamSchema),
  zValidator("json", updateEndpointSchema),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const { version, applyAssigneeToTestItems, ...changes } = c.req.valid("json");

    const existing = await findEndpointDetail(db, id);
    if (!existing || !isVisibleTo(existing, user)) {
      return c.json({ error: ENDPOINT_NOT_FOUND }, 404);
    }
    // 作成・インポートと同じく、削除済みドメインのエンドポイントは管理者でも変更させない
    if (existing.domain.deleted) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    // version 一致を条件にした1文の更新で楽観ロックにする（findings/update.ts と同じ）。
    // 一般ユーザーは、取得後に論理削除された行も更新できないようにする。
    const conditions = [eq(endpoints.id, id), eq(endpoints.version, version)];
    if (!user.isAdmin) {
      conditions.push(eq(endpoints.deleted, false));
    }

    const now = new Date().toISOString();
    const updateEndpoint = db
      .update(endpoints)
      .set({
        ...changes,
        ...(changes.origin !== undefined && {
          origin: toStoredOrigin(changes.origin, existing.domain.url),
        }),
        version: version + 1,
        updatedAt: now,
      })
      .where(and(...conditions))
      .returning();

    let updated: typeof endpoints.$inferSelect | undefined;
    let changedTestItems: EndpointUpdateResponse["changedTestItems"];
    try {
      if (applyAssigneeToTestItems) {
        // 一覧とマトリクスに出ない削除済みのエンドポイントの項目は、管理者でも変えない（bulk-update.ts と同じ）。
        // 既に同じ担当者の項目は書き込まない（D1 は書き込んだ行で課金する）
        const changedTestItem = and(
          eq(testItems.endpointId, id),
          eq(testItems.deleted, false),
          sql`${testItems.assigneeUserId} IS NOT ${changes.assigneeUserId ?? null}`,
          sql`EXISTS (SELECT 1 FROM ${endpoints} WHERE ${and(...conditions, eq(endpoints.deleted, false))})`,
        );
        // 診断項目を先に読み書きし、どの文も更新前のエンドポイントで条件を判定する。
        // 変更前の担当者は、画面で元に戻すときに使う
        [changedTestItems, , [updated]] = await runBatch(db, [
          db
            .select({ id: testItems.id, assigneeUserId: testItems.assigneeUserId })
            .from(testItems)
            .where(changedTestItem)
            .orderBy(testItems.id),
          db
            .update(testItems)
            .set({ assigneeUserId: changes.assigneeUserId, updatedAt: now })
            .where(changedTestItem),
          updateEndpoint,
        ]);
      } else {
        [updated] = await updateEndpoint;
      }
    } catch (err) {
      if (isConstraintError(err, "unique")) {
        return c.json({ error: DUPLICATE_ENDPOINT, code: ENDPOINT_CONFLICT.DUPLICATE }, 409);
      }
      if (isConstraintError(err, "foreignKey")) {
        return c.json({ error: ASSIGNEE_NOT_FOUND }, 400);
      }
      throw err;
    }

    if (!updated) {
      return c.json(VERSION_CONFLICT, 409);
    }
    return c.json<EndpointUpdateResponse>(
      { ...updated, domain: existing.domain, changedTestItems },
      200,
    );
  },
);
