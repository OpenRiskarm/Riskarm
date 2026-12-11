import {
  feasibilityValues,
  listTemplatesQuerySchema,
  severityValues,
  type TemplateListResponse,
  type TemplateOption,
  templateCategoriesQuerySchema,
} from "@riskarm/shared";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findingTemplates } from "../../db/schema";
import { deletedListAdminOnly } from "../../middleware/auth";
import { jsonArrayContains } from "../../shared/json-each";
import {
  caseInsensitive,
  matchesAny,
  orderBy,
  paginate,
  rankSql,
  riskLevelFilter,
  riskRankSql,
  totalCount,
} from "../../shared/list-query";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

const SORT_EXPRESSIONS = {
  title: caseInsensitive(findingTemplates.title),
  riskLevel: riskRankSql(findingTemplates.notFound, findingTemplates.riskLevel),
  severity: rankSql(findingTemplates.severity, severityValues),
  feasibility: rankSql(findingTemplates.feasibility, feasibilityValues),
  id: findingTemplates.id,
  deletedAt: findingTemplates.deletedAt,
};

export const listTemplatesHandler = factory.createHandlers(
  zValidator("query", listTemplatesQuerySchema),
  deletedListAdminOnly("テンプレート"),
  async (c) => {
    const db = c.get("db");
    const query = c.req.valid("query");
    const where = and(
      eq(findingTemplates.deleted, query.deleted === "only"),
      matchesAny(query.q, [findingTemplates.title]),
      matchesAny(query.title, [findingTemplates.title]),
      query.category === undefined ? undefined : eq(findingTemplates.category, query.category),
      riskLevelFilter(findingTemplates.notFound, findingTemplates.riskLevel, query.riskLevel),
      query.severity && eq(findingTemplates.severity, query.severity),
      query.feasibility && eq(findingTemplates.feasibility, query.feasibility),
      query.attributeId === undefined
        ? undefined
        : jsonArrayContains(findingTemplates.attributeIds, query.attributeId),
    );

    const page = await paginate(
      query,
      ({ limit, offset }) =>
        db
          .select({
            id: findingTemplates.id,
            title: findingTemplates.title,
            notFound: findingTemplates.notFound,
            severity: findingTemplates.severity,
            feasibility: findingTemplates.feasibility,
            riskLevel: findingTemplates.riskLevel,
            category: findingTemplates.category,
            attributeIds: findingTemplates.attributeIds,
            deleted: findingTemplates.deleted,
            deletedAt: findingTemplates.deletedAt,
            total: totalCount,
          })
          .from(findingTemplates)
          .where(where)
          .orderBy(orderBy(SORT_EXPRESSIONS[query.sort], query.order), asc(findingTemplates.id))
          .limit(limit)
          .offset(offset),
      () => db.$count(findingTemplates, where),
    );

    return c.json<TemplateListResponse>(page, 200);
  },
);

/**
 * Finding フォームの「テンプレートから挿入」と診断観点の既定のテンプレートの選択肢。
 * 分類ごとにまとめて表示するので分類と題名の順に並べ、分類の無いものは末尾にする
 */
export const templateOptionsHandler = factory.createHandlers(async (c) => {
  const rows = await c
    .get("db")
    .select({
      id: findingTemplates.id,
      label: findingTemplates.title,
      category: findingTemplates.category,
      attributeIds: findingTemplates.attributeIds,
      riskLevel: findingTemplates.riskLevel,
      notFound: findingTemplates.notFound,
    })
    .from(findingTemplates)
    .where(eq(findingTemplates.deleted, false))
    .orderBy(
      sql`${findingTemplates.category} = ''`,
      caseInsensitive(findingTemplates.category),
      caseInsensitive(findingTemplates.title),
      asc(findingTemplates.id),
    );
  return c.json<TemplateOption[]>(rows, 200);
});

/** テンプレートの一覧と削除済みアイテムの画面の、分類の検索欄の選択肢。deleted が "only" なら削除済みのテンプレートの分類（管理者のみ） */
export const templateCategoriesHandler = factory.createHandlers(
  zValidator("query", templateCategoriesQuerySchema),
  deletedListAdminOnly("テンプレート"),
  async (c) => {
    const rows = await c
      .get("db")
      .selectDistinct({ category: findingTemplates.category })
      .from(findingTemplates)
      .where(
        and(
          eq(findingTemplates.deleted, c.req.valid("query").deleted === "only"),
          ne(findingTemplates.category, ""),
        ),
      )
      .orderBy(caseInsensitive(findingTemplates.category));
    return c.json<string[]>(
      rows.map((row) => row.category),
      200,
    );
  },
);
