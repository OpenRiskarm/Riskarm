import {
  GLOBAL_SCOPE,
  listPerspectivesQuerySchema,
  type PerspectiveListResponse,
  type PerspectiveOption,
  PerspectiveTarget,
  perspectiveCategoriesQuerySchema,
  perspectiveOptionsQuerySchema,
} from "@riskarm/shared";
import { and, asc, eq, isNull, ne, or, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, perspectives } from "../../db/schema";
import { authenticatedUser, deletedListAdminOnly } from "../../middleware/auth";
import { jsonArrayContains } from "../../shared/json-each";
import {
  caseInsensitive,
  matchesAny,
  orderBy,
  paginate,
  totalCount,
} from "../../shared/list-query";
import { zValidator } from "../../shared/validator";
import { activeTemplateId } from "../templates/query";
import { usableInDomain, visibleTo } from "./query";

const factory = createFactory<AppEnv>();

const SORT_EXPRESSIONS = {
  id: perspectives.id,
  sortOrder: perspectives.sortOrder,
  title: caseInsensitive(perspectives.title),
  category: caseInsensitive(perspectives.category),
  updatedAt: perspectives.updatedAt,
  deletedAt: perspectives.deletedAt,
};

/** 表示順。同じ表示順なら作成順 */
export const TIEBREAKERS = [asc(perspectives.sortOrder), asc(perspectives.id)];

export const listPerspectivesHandler = factory.createHandlers(
  zValidator("query", listPerspectivesQuerySchema),
  deletedListAdminOnly("診断観点"),
  async (c) => {
    const db = c.get("db");
    const query = c.req.valid("query");

    const where = and(
      eq(perspectives.deleted, query.deleted === "only"),
      visibleTo(authenticatedUser(c)),
      query.category === undefined ? undefined : eq(perspectives.category, query.category),
      query.target === undefined ? undefined : eq(perspectives.target, query.target),
      matchesAny(query.q, [perspectives.title, perspectives.category, perspectives.description]),
      matchesAny(query.title, [perspectives.title]),
      query.method === undefined
        ? undefined
        : and(
            // 遷移フロー対象の診断観点は対象メソッドを持たない
            eq(perspectives.target, PerspectiveTarget.ENDPOINT),
            sql`(json_array_length(${perspectives.appliesToMethods}) = 0 OR ${jsonArrayContains(perspectives.appliesToMethods, query.method)})`,
          ),
      query.attributeId === undefined
        ? undefined
        : jsonArrayContains(perspectives.attributeIds, query.attributeId),
      query.domainId === undefined
        ? undefined
        : query.domainId === GLOBAL_SCOPE
          ? isNull(perspectives.domainId)
          : usableInDomain(query.domainId),
      query.domain === undefined
        ? undefined
        : or(isNull(perspectives.domainId), matchesAny(query.domain, [domains.name])),
    );

    const page = await paginate(
      query,
      ({ limit, offset }) =>
        db
          .select({
            id: perspectives.id,
            title: perspectives.title,
            category: perspectives.category,
            target: perspectives.target,
            appliesToMethods: perspectives.appliesToMethods,
            attributeIds: perspectives.attributeIds,
            defaultTemplateId: activeTemplateId(perspectives.defaultTemplateId),
            domain: { id: domains.id, name: domains.name, deleted: domains.deleted },
            sortOrder: perspectives.sortOrder,
            deleted: perspectives.deleted,
            deletedAt: perspectives.deletedAt,
            createdAt: perspectives.createdAt,
            updatedAt: perspectives.updatedAt,
            total: totalCount,
          })
          .from(perspectives)
          .leftJoin(domains, eq(domains.id, perspectives.domainId))
          .where(where)
          .orderBy(orderBy(SORT_EXPRESSIONS[query.sort], query.order), ...TIEBREAKERS)
          .limit(limit)
          .offset(offset),
      async () => {
        const [row] = await db
          .select({ total: sql<number>`count(*)` })
          .from(perspectives)
          .leftJoin(domains, eq(domains.id, perspectives.domainId))
          .where(where);
        return row?.total ?? 0;
      },
    );

    return c.json<PerspectiveListResponse>(page, 200);
  },
);

export const perspectiveOptionsHandler = factory.createHandlers(
  zValidator("query", perspectiveOptionsQuerySchema),
  async (c) => {
    const { domainId } = c.req.valid("query");
    const rows = await c
      .get("db")
      .select({
        id: perspectives.id,
        label: perspectives.title,
        category: perspectives.category,
        target: perspectives.target,
        appliesToMethods: perspectives.appliesToMethods,
        attributeIds: perspectives.attributeIds,
        domainId: perspectives.domainId,
      })
      .from(perspectives)
      .where(
        and(
          eq(perspectives.deleted, false),
          visibleTo(authenticatedUser(c)),
          domainId === undefined ? isNull(perspectives.domainId) : usableInDomain(domainId),
        ),
      )
      .orderBy(...TIEBREAKERS);
    return c.json<PerspectiveOption[]>(rows, 200);
  },
);

/**
 * 一覧の検索欄と入力候補に使う、有効な診断観点の分類。すべてのスコープのものを、
 * 診断観点の表示順で最初に現れる順（分類の定義の順）に並べる。deleted=only は削除済みの一覧用（管理者のみ）
 */
export const perspectiveCategoriesHandler = factory.createHandlers(
  zValidator("query", perspectiveCategoriesQuerySchema),
  deletedListAdminOnly("診断観点"),
  async (c) => {
    const deletedOnly = c.req.valid("query").deleted === "only";
    const rows = await c
      .get("db")
      .select({ category: perspectives.category })
      .from(perspectives)
      .where(
        and(
          eq(perspectives.deleted, deletedOnly),
          ne(perspectives.category, ""),
          visibleTo(authenticatedUser(c)),
        ),
      )
      .orderBy(...TIEBREAKERS);
    return c.json<string[]>([...new Set(rows.map((row) => row.category))], 200);
  },
);
