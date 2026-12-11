import {
  domainOrigin,
  type EndpointListResponse,
  type EndpointOption,
  endpointOptionLabel,
  listEndpointsQuerySchema,
} from "@riskarm/shared";
import { and, eq, or, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authzSplitEndpoints, endpoints, users } from "../../db/schema";
import { authenticatedUser, deletedListAdminOnly } from "../../middleware/auth";
import {
  assigneeCondition,
  caseInsensitive,
  matchesAny,
  orderBy,
  paginate,
  totalCount,
} from "../../shared/list-query";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { ENDPOINT_ORDER, methodRank } from "./query";
import { domainEndpointParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

const SORT_EXPRESSIONS = {
  path: caseInsensitive(endpoints.path),
  method: methodRank,
  origin: caseInsensitive(endpoints.origin),
  createdAt: endpoints.createdAt,
  updatedAt: endpoints.updatedAt,
  deletedAt: endpoints.deletedAt,
};

/** パラメータ名の部分一致。JSON のキー名や in・required の値には一致させない */
function parameterNameFilter(q: string | undefined) {
  const condition = matchesAny(q, [sql`json_extract(value, '$.name')`]);
  return (
    condition && sql`EXISTS (SELECT 1 FROM json_each(${endpoints.parameters}) WHERE ${condition})`
  );
}

/** 担当者名の部分一致。一致するユーザーを1回だけ引き、エンドポイントの行ごとには users を読まない */
function assigneeNameFilter(q: string | undefined) {
  const condition = matchesAny(q, [users.username]);
  return (
    condition &&
    sql`${endpoints.assigneeUserId} IN (SELECT ${users.id} FROM ${users} WHERE ${condition})`
  );
}

/**
 * オリジンの部分一致。origin が空の行はドメインの URL のオリジンを使うので、
 * そのオリジンが語を含めば空の行も一致にする（大文字小文字は区別しない）
 */
function originFilter(q: string | undefined, domainUrl: string) {
  if (!q) return undefined;
  const includesDomainOrigin = domainOrigin(domainUrl).toLowerCase().includes(q.toLowerCase());
  return or(
    matchesAny(q, [endpoints.origin]),
    includesDomainOrigin ? eq(endpoints.origin, "") : undefined,
  );
}

export const listEndpointsHandler = factory.createHandlers(
  zValidator("param", domainEndpointParamSchema),
  zValidator("query", listEndpointsQuerySchema),
  deletedListAdminOnly("エンドポイント", "include"),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { domainId } = c.req.valid("param");
    const query = c.req.valid("query");

    const includeDeleted = query.deleted === "include";
    const domain = await findReadableDomain(db, domainId, user);
    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    const where = and(
      eq(endpoints.domainId, domainId),
      includeDeleted ? undefined : eq(endpoints.deleted, false),
      matchesAny(query.q, [endpoints.path, endpoints.description]),
      query.method === undefined ? undefined : eq(endpoints.method, query.method),
      matchesAny(query.path, [endpoints.path]),
      matchesAny(query.description, [endpoints.description]),
      originFilter(query.origin, domain.url),
      parameterNameFilter(query.parameters),
      query.source === undefined ? undefined : eq(endpoints.source, query.source),
      assigneeNameFilter(query.assignee),
      assigneeCondition(endpoints.assigneeUserId, query.assigneeUserId),
    );

    const page = await paginate(
      query,
      ({ limit, offset }) =>
        db
          .select({
            id: endpoints.id,
            domainId: endpoints.domainId,
            origin: endpoints.origin,
            method: endpoints.method,
            path: endpoints.path,
            description: endpoints.description,
            parameters: endpoints.parameters,
            source: endpoints.source,
            assigneeUserId: endpoints.assigneeUserId,
            version: endpoints.version,
            deleted: endpoints.deleted,
            deletedAt: endpoints.deletedAt,
            createdAt: endpoints.createdAt,
            updatedAt: endpoints.updatedAt,
            total: totalCount,
          })
          .from(endpoints)
          .where(where)
          .orderBy(orderBy(SORT_EXPRESSIONS[query.sort], query.order), ...ENDPOINT_ORDER)
          .limit(limit)
          .offset(offset),
      () => db.$count(endpoints, where),
    );

    return c.json<EndpointListResponse>(
      {
        ...page,
        items: page.items.map((row) => ({ ...row, label: endpointOptionLabel(row, domain.url) })),
      },
      200,
    );
  },
);

export const endpointOptionsHandler = factory.createHandlers(
  zValidator("param", domainEndpointParamSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");

    const domain = await findReadableDomain(db, domainId, authenticatedUser(c));
    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    // split は認可マトリクスで他の利用者のデータの行に分けたか（発生箇所のロールの選択肢に使う）
    const rows = await db
      .select({
        id: endpoints.id,
        method: endpoints.method,
        origin: endpoints.origin,
        path: endpoints.path,
        split: sql<boolean>`${authzSplitEndpoints.endpointId} IS NOT NULL`.mapWith(Boolean),
      })
      .from(endpoints)
      .leftJoin(authzSplitEndpoints, eq(authzSplitEndpoints.endpointId, endpoints.id))
      .where(and(eq(endpoints.domainId, domainId), eq(endpoints.deleted, false)))
      .orderBy(...ENDPOINT_ORDER);

    // 表示名は空のオリジンをドメインの URL で補う（client はそのまま表示する）
    return c.json<EndpointOption[]>(
      rows.map((row) => ({ ...row, label: endpointOptionLabel(row, domain.url) })),
      200,
    );
  },
);
