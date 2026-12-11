import {
  domainFindingListQuerySchema,
  type FindingListResponse,
  type FindingLocation,
  type FindingOption,
} from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { endpoints, findingLocations, findings } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { inJsonArray } from "../../shared/json-each";
import { matchesAny } from "../../shared/list-query";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { loadFindingLocations } from "./locations";
import { listFindingItems } from "./query";
import { domainFindingParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/**
 * 発生箇所の「メソッド パス」かパラメータ名の部分一致。
 * finding_locations は (finding_id, sort_order) のインデックス、endpoints は主キーで引く
 */
function locationFilter(q: string | undefined) {
  const condition = matchesAny(q, [
    sql`${endpoints.method} || ' ' || ${endpoints.path}`,
    findingLocations.parameter,
  ]);
  return (
    condition &&
    sql`EXISTS (SELECT 1 FROM ${findingLocations} INNER JOIN ${endpoints} ON ${endpoints.id} = ${findingLocations.endpointId} WHERE ${findingLocations.findingId} = ${findings.id} AND ${condition})`
  );
}

/**
 * ドメイン配下の Finding 一覧。全体の一覧（list.ts）とは規則が異なる。
 * - ドメインが存在しない、または削除済みを非管理者が見た場合は 404
 * - 管理者には、ドメインが削除済みでも配下の Finding を返す
 */
export const listDomainFindingsHandler = factory.createHandlers(
  zValidator("param", domainFindingParamSchema),
  zValidator("query", domainFindingListQuerySchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const query = c.req.valid("query");

    if (!(await findReadableDomain(db, domainId, authenticatedUser(c)))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    const where = and(
      eq(findings.domainId, domainId),
      eq(findings.deleted, false),
      locationFilter(query.location),
    );
    const page = await listFindingItems(db, query, where);

    // 発生箇所の列はドメイン詳細の表だけにあるので、ここでページ内の行の分だけ読む
    const ids = page.items.map((item) => item.id);
    const locations =
      ids.length > 0
        ? await loadFindingLocations(db, inJsonArray(findingLocations.findingId, ids))
        : new Map<number, FindingLocation[]>();
    const items = page.items.map((item) => ({
      ...item,
      // 要約なので、パラメータ違いで同じエンドポイントが並ぶ行は1つにまとめる
      locations: [
        ...new Map(
          (locations.get(item.id) ?? []).map(({ method, path }) => [
            `${method} ${path}`,
            { method, path },
          ]),
        ).values(),
      ],
    }));
    return c.json<FindingListResponse>({ ...page, items }, 200);
  },
);

/** 本文で参照できる Finding。参照の候補と、参照を表示するときの今のタイトルに使う */
export const findingOptionsHandler = factory.createHandlers(
  zValidator("param", domainFindingParamSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");

    if (!(await findReadableDomain(db, domainId, authenticatedUser(c)))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    const rows = await db
      .select({ id: findings.id, title: findings.title, notFound: findings.notFound })
      .from(findings)
      .where(and(eq(findings.domainId, domainId), eq(findings.deleted, false)))
      .orderBy(findings.id);
    return c.json<FindingOption[]>(rows, 200);
  },
);
