import {
  FLOW_NOT_FOUND,
  type FlowResponse,
  updateFlowSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { flowSteps, flows } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { activeDomainExists, DOMAIN_NOT_FOUND } from "../domains/query";
import { findFlow, insertFlowSteps, isVisibleTo, toFlowSteps, validateFlowSteps } from "./query";
import { flowIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 名前・説明・ステップをまとめて置き換える */
export const updateFlowHandler = factory.createHandlers(
  zValidator("param", flowIdParamSchema),
  zValidator("json", updateFlowSchema),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { id } = c.req.valid("param");
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const { version, steps, ...data } = stripAttachmentSignaturesInRecord(c.req.valid("json"));

    const found = await findFlow(db, id);
    if (!found || !isVisibleTo(found, user)) {
      return c.json({ error: FLOW_NOT_FOUND }, 404);
    }
    // 削除済みドメインの遷移フローは管理者でも変更させない
    if (found.domain.deleted) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    const refs = await validateFlowSteps(db, found.flow.domainId, steps, id);
    if ("error" in refs) {
      return c.json({ error: refs.error }, 400);
    }

    // 一般ユーザーは、取得後に論理削除された遷移フローも更新できない
    const updateCondition = and(
      eq(flows.id, id),
      eq(flows.version, version),
      activeDomainExists(flows.domainId),
      user.isAdmin ? undefined : eq(flows.deleted, false),
    );
    // ステップの置き換えも version 一致を条件にする。遷移フローの UPDATE を最後に置くので、
    // 同じ batch（トランザクション）の前の文が見る version は、この更新の成否と一致する
    const versionMatches = sql`EXISTS (SELECT 1 FROM ${flows} WHERE ${updateCondition})`;
    const [, , [updated]] = await runBatch(db, [
      db.delete(flowSteps).where(and(eq(flowSteps.flowId, id), versionMatches)),
      insertFlowSteps(db, id, steps, versionMatches),
      db
        .update(flows)
        .set({ ...data, version: version + 1, updatedAt: new Date().toISOString() })
        .where(updateCondition)
        .returning(),
    ]);

    if (!updated) {
      return c.json(VERSION_CONFLICT, 409);
    }
    return c.json<FlowResponse>(
      { ...updated, steps: toFlowSteps(steps, refs, found.domain.url) },
      200,
    );
  },
);
