import { createPerspectiveSchema, type PerspectiveResponse } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { perspectives } from "../../db/schema";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { isConstraintError } from "../../shared/db-errors";
import { zValidator } from "../../shared/validator";
import { existingAttributeIdsSql } from "../attributes/existing-ids";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { isSelectableTemplate } from "../templates/query";
import { perspectiveColumns, toPerspectiveResponse } from "./query";
import { DEFAULT_TEMPLATE_NOT_FOUND } from "./schema";

const factory = createFactory<AppEnv>();

export const createPerspectiveHandler = factory.createHandlers(
  zValidator("json", createPerspectiveSchema),
  async (c) => {
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const input = stripAttachmentSignaturesInRecord(c.req.valid("json"));
    const db = c.get("db");
    const data = {
      ...input,
      attributeIds: existingAttributeIdsSql(input.attributeIds),
    };

    if (input.domainId !== null && !(await findActiveDomain(db, input.domainId))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 400);
    }
    // 削除済みのテンプレートは外部キーでは拒否できない
    if (!(await isSelectableTemplate(db, input.defaultTemplateId))) {
      return c.json({ error: DEFAULT_TEMPLATE_NOT_FOUND }, 400);
    }

    let created: typeof perspectives.$inferSelect;
    try {
      [created] = await db.insert(perspectives).values(data).returning(perspectiveColumns);
    } catch (err) {
      if (isConstraintError(err, "foreignKey")) {
        return c.json({ error: DEFAULT_TEMPLATE_NOT_FOUND }, 400);
      }
      throw err;
    }
    return c.json<PerspectiveResponse>(await toPerspectiveResponse(db, created), 201);
  },
);
