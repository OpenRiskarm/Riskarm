import { type DomainListResponse, type DomainOption, domainListQuerySchema } from "@riskarm/shared";
import { and, asc, desc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains } from "../../db/schema";
import { deletedListAdminOnly } from "../../middleware/auth";
import {
  caseInsensitive,
  matchesAny,
  orderBy,
  paginate,
  totalCount,
} from "../../shared/list-query";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

const SORT_EXPRESSIONS = {
  createdAt: domains.createdAt,
  id: domains.id,
  name: caseInsensitive(domains.name),
  url: caseInsensitive(domains.url),
  startDate: domains.startDate,
  deletedAt: domains.deletedAt,
};

export const listDomainsHandler = factory.createHandlers(
  zValidator("query", domainListQuerySchema),
  deletedListAdminOnly("ドメイン"),
  async (c) => {
    const db = c.get("db");
    const query = c.req.valid("query");

    const where = and(
      eq(domains.deleted, query.deleted === "only"),
      matchesAny(query.q, [domains.name, domains.description, domains.url]),
      matchesAny(query.name, [domains.name]),
      matchesAny(query.description, [domains.description]),
      matchesAny(query.url, [domains.url]),
    );

    const page = await paginate(
      query,
      ({ limit, offset }) =>
        db
          .select({
            id: domains.id,
            name: domains.name,
            description: domains.description,
            url: domains.url,
            startDate: domains.startDate,
            endDate: domains.endDate,
            attributeIds: domains.attributeIds,
            createdAt: domains.createdAt,
            deleted: domains.deleted,
            deletedAt: domains.deletedAt,
            total: totalCount,
          })
          .from(domains)
          .where(where)
          .orderBy(
            orderBy(SORT_EXPRESSIONS[query.sort], query.order),
            asc(domains.endDate),
            desc(domains.id),
          )
          .limit(limit)
          .offset(offset),
      () => db.$count(domains, where),
    );

    return c.json<DomainListResponse>(page, 200);
  },
);

/** Finding 一覧の検索欄などで使う、有効なドメインの選択肢 */
export const domainOptionsHandler = factory.createHandlers(async (c) => {
  const rows = await c
    .get("db")
    .select({ id: domains.id, label: domains.name, url: domains.url })
    .from(domains)
    .where(eq(domains.deleted, false))
    .orderBy(caseInsensitive(domains.name), asc(domains.id));
  return c.json<DomainOption[]>(rows, 200);
});
