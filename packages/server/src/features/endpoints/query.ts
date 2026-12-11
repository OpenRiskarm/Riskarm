import {
  type EndpointDetailResponse,
  type EndpointSummary,
  httpMethodValues,
} from "@riskarm/shared";
import { and, asc, eq, type SQL, sql } from "drizzle-orm";
import type { AppEnv, SafeUser } from "../../app";
import { domains, endpoints } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import { rankSql } from "../../shared/list-query";

type Db = AppEnv["Variables"]["db"];

export const methodRank = rankSql(endpoints.method, httpMethodValues);

/**
 * エンドポイントの既定の並び（パス → メソッドの意味順 → id）。
 * 同じ値の行の並びを毎回同じにする（ページをまたいで行が入れ替わらないように）ため、
 * 一覧のソートの後ろにも付ける。診断項目と認可マトリクスの行の並びにも使う。
 */
export const ENDPOINT_ORDER = [
  asc(endpoints.path),
  asc(methodRank),
  asc(endpoints.method),
  asc(endpoints.id),
];

/**
 * ドメインの有効なエンドポイントを既定の並びで。origin は空のまま返す。
 * async にしてあるのは、返り値を複数箇所で await しても SQL を1回だけ実行するため
 * （drizzle のクエリは await のたびに実行される）。
 */
export async function selectActiveEndpoints(db: Db, domainId: number): Promise<EndpointSummary[]> {
  return db
    .select({
      id: endpoints.id,
      method: endpoints.method,
      origin: endpoints.origin,
      path: endpoints.path,
    })
    .from(endpoints)
    .where(and(eq(endpoints.domainId, domainId), eq(endpoints.deleted, false)))
    .orderBy(...ENDPOINT_ORDER);
}

export const ENDPOINT_NOT_FOUND = "エンドポイントが見つかりません";
export const DUPLICATE_ENDPOINT = "同じメソッド・オリジン・パスのエンドポイントが既にあります";

export async function findEndpointDetail(
  db: Db,
  id: number,
): Promise<EndpointDetailResponse | undefined> {
  const [row] = await db
    .select({
      endpoint: endpoints,
      domain: { id: domains.id, name: domains.name, url: domains.url, deleted: domains.deleted },
    })
    .from(endpoints)
    .innerJoin(domains, eq(endpoints.domainId, domains.id))
    .where(eq(endpoints.id, id));
  return row && { ...row.endpoint, domain: row.domain };
}

/**
 * 他の記録に紐付けられるエンドポイント（同じドメインの有効なものと、`linked` が真のもの）。
 * 紐付け済みを含めるのは、紐付けた後にエンドポイントが削除されても記録の編集を妨げないため。
 * 1件でも指定できないものがあれば undefined。
 *
 * @param linked 紐付け済みの判定。`endpoints.id` を参照する SQL 式
 * @example
 * findUsableEndpoints(db, domainId, ids, sql`EXISTS (SELECT 1 FROM scan_run_endpoints WHERE ... = endpoints.id)`)
 */
export async function findUsableEndpoints(
  db: Db,
  domainId: number,
  endpointIds: readonly number[],
  linked?: SQL,
): Promise<Map<number, EndpointSummary & { deleted: boolean }> | undefined> {
  const ids = [...new Set(endpointIds)];
  if (ids.length === 0) {
    return new Map();
  }
  // 主キーだけで引き、ドメインと削除の判定はここで行う。
  // domain_id を条件に入れると、ドメインの索引が選ばれてドメイン内の全エンドポイントを読む
  const rows = await db
    .select({
      id: endpoints.id,
      method: endpoints.method,
      origin: endpoints.origin,
      path: endpoints.path,
      domainId: endpoints.domainId,
      deleted: endpoints.deleted,
      // 選択列の中では drizzle が列名から表名を外すので、linked は表名付きで書く
      linked: linked ?? sql<number>`0`,
    })
    .from(endpoints)
    .where(inJsonArray(endpoints.id, ids));
  const usable = rows.filter((row) => row.domainId === domainId && (!row.deleted || row.linked));
  if (usable.length !== ids.length) {
    return undefined;
  }
  return new Map(
    usable.map(({ id, method, origin, path, deleted }) => [
      id,
      { id, method, origin, path, deleted },
    ]),
  );
}

/** 一般ユーザーには、削除済みのエンドポイントと削除済みドメインのエンドポイントを見せない */
export function isVisibleTo(detail: EndpointDetailResponse, user: SafeUser | undefined): boolean {
  return Boolean(user?.isAdmin) || (!detail.deleted && !detail.domain.deleted);
}

// 報告書と発生箇所の表示も同じ規則で補う
export { domainOrigin } from "@riskarm/shared";
