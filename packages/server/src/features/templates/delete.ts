import type { TemplateResponse } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findingTemplates } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { recordRevision } from "../revisions/record";
import { TEMPLATE_NOT_FOUND, templateIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 論理削除（deleted が true）と復元。ドメインと同じく冪等で、存在しない場合だけ 404。変更は更新履歴に残す */
const setDeleted = (deleted: boolean) =>
  factory.createHandlers(zValidator("param", templateIdParamSchema), async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const where = eq(findingTemplates.id, id);
    const [, [template]] = await runBatch(db, [
      recordRevision(db, {
        entity: "template",
        where,
        next: { deleted },
        userId: authenticatedUser(c).id,
        now: new Date().toISOString(),
      }),
      db
        .update(findingTemplates)
        .set(softDeleteSet(findingTemplates, deleted))
        .where(where)
        .returning(),
    ]);

    if (!template) {
      return c.json({ error: TEMPLATE_NOT_FOUND }, 404);
    }

    notify(c, {
      kind: deleted ? "template.deleted" : "template.restored",
      actor: actorName(c),
      template: { id: template.id, title: template.title },
    });

    return deleted
      ? c.json({ success: true, id: template.id }, 200)
      : c.json<TemplateResponse>(template, 200);
  });

export const deleteTemplateHandler = setDeleted(true);
export const restoreTemplateHandler = setDeleted(false);
