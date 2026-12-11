import {
  PERSPECTIVE_NOT_FOUND,
  type PerspectiveResponse,
  PerspectiveTarget,
  updatePerspectiveSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { perspectives } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { isConstraintError } from "../../shared/db-errors";
import { isVersionConflict, nextVersion, versionMatches } from "../../shared/optional-version";
import { zValidator } from "../../shared/validator";
import { existingAttributeIdsSql } from "../attributes/existing-ids";
import { activeTemplateExists, isSelectableTemplate } from "../templates/query";
import { perspectiveColumns, toPerspectiveResponse, visibleTo } from "./query";
import { DEFAULT_TEMPLATE_NOT_FOUND, perspectiveIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const updatePerspectiveHandler = factory.createHandlers(
  zValidator("param", perspectiveIdParamSchema),
  zValidator("json", updatePerspectiveSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const { version, ...input } = stripAttachmentSignaturesInRecord(c.req.valid("json"));
    const changes = {
      ...input,
      // 対象メソッドはエンドポイント対象のときだけ使う。対象は更新の文の中で判定し、別に読まない
      appliesToMethods:
        input.appliesToMethods &&
        sql`CASE WHEN ${perspectives.target} = ${PerspectiveTarget.FLOW} THEN '[]' ELSE ${JSON.stringify(input.appliesToMethods)} END`,
      attributeIds: existingAttributeIdsSql(input.attributeIds),
      // 削除済みの既定のテンプレートは未設定として返すので、未設定を送り返されても紐づけを残す（復元すれば戻る）
      defaultTemplateId:
        input.defaultTemplateId === null
          ? sql`CASE WHEN ${activeTemplateExists(perspectives.defaultTemplateId)} THEN NULL ELSE ${perspectives.defaultTemplateId} END`
          : input.defaultTemplateId,
    };

    // 一般ユーザーは削除済みの診断観点と、削除されたドメインに固有の診断観点を更新できない
    const user = authenticatedUser(c);
    const conditions = [eq(perspectives.id, id), visibleTo(user)];
    if (!user.isAdmin) {
      conditions.push(eq(perspectives.deleted, false));
    }

    const db = c.get("db");
    // 削除済みのテンプレートは外部キーでは拒否できない
    if (!(await isSelectableTemplate(db, input.defaultTemplateId))) {
      return c.json({ error: DEFAULT_TEMPLATE_NOT_FOUND }, 400);
    }
    let updated: typeof perspectives.$inferSelect | undefined;
    try {
      [updated] = await db
        .update(perspectives)
        .set({
          ...changes,
          version: nextVersion(perspectives.version),
          updatedAt: new Date().toISOString(),
        })
        .where(and(...conditions, versionMatches(perspectives.version, version)))
        .returning(perspectiveColumns);
    } catch (err) {
      if (isConstraintError(err, "foreignKey")) {
        return c.json({ error: DEFAULT_TEMPLATE_NOT_FOUND }, 400);
      }
      throw err;
    }

    if (!updated) {
      if (await isVersionConflict(db, perspectives, and(...conditions), version)) {
        return c.json(VERSION_CONFLICT, 409);
      }
      return c.json({ error: PERSPECTIVE_NOT_FOUND }, 404);
    }
    return c.json<PerspectiveResponse>(await toPerspectiveResponse(db, updated), 200);
  },
);
