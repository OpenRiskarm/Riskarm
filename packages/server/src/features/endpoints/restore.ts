import {
  type BulkRestoreResponse,
  bulkIdsSchema,
  type EndpointDetailResponse,
  toStoredOrigin,
} from "@riskarm/shared";
import { and, eq, not, type SQL, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, endpoints } from "../../db/schema";
import { runBatch } from "../../shared/batch";
import { sortedIds } from "../../shared/bulk-soft-delete";
import { isConstraintError } from "../../shared/db-errors";
import { eqWithoutIndex } from "../../shared/index-hints";
import { inJsonArray } from "../../shared/json-each";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { DUPLICATE_ENDPOINT, ENDPOINT_NOT_FOUND, findEndpointDetail } from "./query";
import { endpointIdParamSchema } from "./schema";

type Db = AppEnv["Variables"]["db"];

const factory = createFactory<AppEnv>();

interface RestoreTarget {
  domainId: number;
  origin: string;
  method: string;
  path: string;
  domainUrl: string;
}

/** 同じドメイン・メソッド・パスで、origin が値の式に一致する有効な行があるか */
const activeRowExists = (target: RestoreTarget, origin: SQL | string) =>
  sql`EXISTS (SELECT 1 FROM ${endpoints} AS other WHERE other.domain_id = ${target.domainId} AND other.deleted = 0 AND other.method = ${target.method} AND other.path = ${target.path} AND other.origin = ${origin})`;

/**
 * 復元する行のオリジンの式。削除中にドメインの URL が変わっていることがあるので、作成と同じ規則でそろえる。
 * ただし同じメソッド・パスの空のオリジンの有効な行があれば、ドメインの URL 変更時のそろえ直しと同じく
 * 明示のオリジンのまま復元する（一覧に重複として見える）。
 * 有効な行は更新を実行するときに読むので、同じ batch で先に復元した行も数える
 */
function restoredOrigin(target: RestoreTarget): SQL {
  const storedOrigin = toStoredOrigin(target.origin, target.domainUrl);
  if (storedOrigin === target.origin) return sql`${target.origin}`;
  return sql`CASE WHEN ${activeRowExists(target, "")} THEN ${target.origin} ELSE ${storedOrigin} END`;
}

export const restoreEndpointHandler = factory.createHandlers(
  zValidator("param", endpointIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const existing = await findEndpointDetail(db, id);
    if (!existing) {
      return c.json({ error: ENDPOINT_NOT_FOUND }, 404);
    }

    // 削除後に同じキーで登録し直した行があると、部分 unique インデックスに反する
    let restored: { id: number } | undefined;
    try {
      [restored] = await db
        .update(endpoints)
        .set({
          origin: restoredOrigin({ ...existing, domainUrl: existing.domain.url }),
          ...softDeleteSet(endpoints, false),
        })
        .where(eq(endpoints.id, id))
        .returning({ id: endpoints.id });
    } catch (err) {
      if (isConstraintError(err, "unique")) {
        return c.json({ error: DUPLICATE_ENDPOINT }, 409);
      }
      throw err;
    }

    const detail = restored && (await findEndpointDetail(db, restored.id));
    if (!detail) {
      return c.json({ error: ENDPOINT_NOT_FOUND }, 404);
    }
    return c.json<EndpointDetailResponse>(detail, 200);
  },
);

/** 削除済みの行を 1 件復元する文。同じキーの有効な行があれば変えない（一意索引に反して batch 全体を失敗させない） */
function restoreIfFree(db: Db, id: number, target: RestoreTarget) {
  const origin = restoredOrigin(target);
  return db
    .update(endpoints)
    .set({ origin, ...softDeleteSet(endpoints, false) })
    .where(
      and(
        eq(endpoints.id, id),
        eqWithoutIndex(endpoints.deleted, 1),
        not(activeRowExists(target, origin)),
      ),
    )
    .returning({ id: endpoints.id });
}

/**
 * 削除済みのエンドポイントの一括復元（管理者用、adminRequired の後に置く）。
 * 行を 1 回で読み、行ごとの更新を 1 つの batch で id の順に送る。オリジンの規則は単体の復元と同じ。
 * 同じキーの有効な行がある行（同じ要求の中で先に復元した行を含む）は復元せず、応答の id から除く
 */
export const bulkRestoreEndpointsHandler = factory.createHandlers(
  zValidator("json", bulkIdsSchema),
  async (c) => {
    const db = c.get("db");
    const { ids } = c.req.valid("json");

    const targets = await db
      .select({
        id: endpoints.id,
        domainId: endpoints.domainId,
        origin: endpoints.origin,
        method: endpoints.method,
        path: endpoints.path,
        domainUrl: domains.url,
      })
      .from(endpoints)
      .innerJoin(domains, eq(domains.id, endpoints.domainId))
      .where(and(inJsonArray(endpoints.id, ids), eqWithoutIndex(endpoints.deleted, 1)))
      .orderBy(endpoints.id);
    const [first, ...rest] = targets.map((target) => restoreIfFree(db, target.id, target));
    if (!first) {
      return c.json<BulkRestoreResponse>({ restoredIds: [] }, 200);
    }

    const results = await runBatch(db, [first, ...rest]);
    return c.json<BulkRestoreResponse>({ restoredIds: sortedIds(results.flat()) }, 200);
  },
);
