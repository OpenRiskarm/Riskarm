import { calculateRiskLevel, updateTemplateSchema, VERSION_CONFLICT } from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findingTemplates } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { existingAttributeIdsSql } from "../attributes/existing-ids";
import { recordRevision } from "../revisions/record";
import { TEMPLATE_NOT_FOUND, templateIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const updateTemplateHandler = factory.createHandlers(
  zValidator("param", templateIdParamSchema),
  zValidator("json", updateTemplateSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const { version, ...data } = stripAttachmentSignaturesInRecord(c.req.valid("json"));

    // 削除済みのテンプレートは復元するまで更新しない
    const active = and(eq(findingTemplates.id, id), eq(findingTemplates.deleted, false));
    const [existing] = await db.select().from(findingTemplates).where(active);

    if (!existing) {
      return c.json({ error: TEMPLATE_NOT_FOUND }, 404);
    }

    // 省略されたフィールドは現在値を保つ。notFound の切り替えで severity などを初期化すると、
    // 戻したときに入力済みの内容が失われる。attributeIds は省略なら undefined で列を変えない。
    // 読んだ値を書き戻すと、その間に属性の削除で外れた id が戻る。
    const merged = {
      title: data.title ?? existing.title,
      notFound: data.notFound ?? existing.notFound,
      severity: data.severity ?? existing.severity,
      feasibility: data.feasibility ?? existing.feasibility,
      severityReason: data.severityReason ?? existing.severityReason,
      feasibilityReason: data.feasibilityReason ?? existing.feasibilityReason,
      description: data.description ?? existing.description,
      reproductionSteps: data.reproductionSteps ?? existing.reproductionSteps,
      solutions: data.solutions ?? existing.solutions,
      otherRemarks: data.otherRemarks ?? existing.otherRemarks,
      references: data.references ?? existing.references,
      category: data.category ?? existing.category,
      attributeIds: existingAttributeIdsSql(data.attributeIds),
    };

    const where = and(
      active,
      version === undefined ? undefined : eq(findingTemplates.version, version),
    );
    const [, [updated]] = await runBatch(db, [
      recordRevision(db, {
        entity: "template",
        where,
        next: merged,
        userId: authenticatedUser(c).id,
        now: new Date().toISOString(),
      }),
      db
        .update(findingTemplates)
        .set({
          ...merged,
          riskLevel: calculateRiskLevel(merged.severity, merged.feasibility),
          version: sql`${findingTemplates.version} + 1`,
        })
        .where(where)
        .returning(),
    ]);

    if (!updated) {
      // 更新されなかった理由がバージョンの不一致か、取得と更新の間の削除かを読み直して分ける
      const current =
        version !== undefined &&
        (await db.select({ id: findingTemplates.id }).from(findingTemplates).where(active).get());
      if (current) {
        return c.json(VERSION_CONFLICT, 409);
      }
      return c.json({ error: TEMPLATE_NOT_FOUND }, 404);
    }

    notify(c, {
      kind: "template.updated",
      actor: actorName(c),
      template: { id: updated.id, title: updated.title },
    });

    return c.json(updated, 200);
  },
);
