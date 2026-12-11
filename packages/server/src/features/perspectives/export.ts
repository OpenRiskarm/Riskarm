import type { PerspectiveTransfer } from "@riskarm/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { attributes, findingTemplates, perspectives } from "../../db/schema";
import { TIEBREAKERS } from "./list";

const factory = createFactory<AppEnv>();

/** 削除されていないテンプレートとグローバルの診断観点を、DB ごとに違う id を名前とタイトルに置き換えて返す */
export const exportPerspectivesHandler = factory.createHandlers(async (c) => {
  const db = c.get("db");
  const [attributeRows, templateRows, perspectiveRows] = await Promise.all([
    db.select({ id: attributes.id, name: attributes.name }).from(attributes),
    db
      .select()
      .from(findingTemplates)
      .where(eq(findingTemplates.deleted, false))
      .orderBy(asc(findingTemplates.id)),
    db
      .select()
      .from(perspectives)
      .where(and(isNull(perspectives.domainId), eq(perspectives.deleted, false)))
      .orderBy(...TIEBREAKERS),
  ]);
  const attributeNames = new Map(attributeRows.map(({ id, name }) => [id, name]));
  const toNames = (ids: number[]) => ids.flatMap((id) => attributeNames.get(id) ?? []);
  const templateTitles = new Map(templateRows.map(({ id, title }) => [id, title]));

  return c.json<PerspectiveTransfer>({
    version: 1,
    // id と更新履歴のバージョンは DB ごとに違うので書き出さない
    templates: templateRows.map(
      ({
        id: _,
        riskLevel: __,
        version: ___,
        deleted: ____,
        deletedAt: _____,
        attributeIds,
        ...template
      }) => ({
        ...template,
        attributes: toNames(attributeIds),
      }),
    ),
    perspectives: perspectiveRows.map((p) => ({
      title: p.title,
      category: p.category,
      description: p.description,
      procedure: p.procedure,
      remediation: p.remediation,
      references: p.references,
      target: p.target,
      appliesToMethods: p.appliesToMethods,
      sortOrder: p.sortOrder,
      attributes: toNames(p.attributeIds),
      defaultTemplate:
        p.defaultTemplateId === null ? null : (templateTitles.get(p.defaultTemplateId) ?? null),
    })),
  });
});
