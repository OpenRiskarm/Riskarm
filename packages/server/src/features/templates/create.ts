import { calculateRiskLevel, createTemplateSchema } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findingTemplates } from "../../db/schema";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { existingAttributeIdsSql } from "../attributes/existing-ids";

const factory = createFactory<AppEnv>();

export const createTemplateHandler = factory.createHandlers(
  zValidator("json", createTemplateSchema),
  async (c) => {
    const db = c.get("db");
    const data = stripAttachmentSignaturesInRecord(c.req.valid("json"));

    // notFound でも入力値は初期化しない。riskLevel は severity × feasibility から常に導出する
    const [template] = await db
      .insert(findingTemplates)
      .values({
        ...data,
        attributeIds: existingAttributeIdsSql(data.attributeIds),
        riskLevel: calculateRiskLevel(data.severity, data.feasibility),
      })
      .returning();

    notify(c, {
      kind: "template.created",
      actor: actorName(c),
      template: { id: template.id, title: template.title },
    });

    return c.json(template, 201);
  },
);
