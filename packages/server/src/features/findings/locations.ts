import {
  AuthzTarget,
  type EndpointSummary,
  type FindingLocation,
  type findingLocationInputSchema,
  LOCATION_NOT_SPLIT,
} from "@riskarm/shared";
import { asc, eq, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import type { AppEnv } from "../../app";
import {
  authzSplitEndpoints,
  domainRoles,
  domains,
  endpoints,
  findingLocations,
  findings,
} from "../../db/schema";
import { findUsableRoles } from "../authz/query";
import { domainOrigin, findUsableEndpoints } from "../endpoints/query";

type Db = AppEnv["Variables"]["db"];
type LocationInput = z.output<typeof findingLocationInputSchema>;

export const LOCATION_ENDPOINT_NOT_FOUND = "発生箇所のエンドポイントが見つかりません";
export const LOCATION_ROLE_NOT_FOUND = "発生箇所のロールが見つかりません";

/** 発生箇所が参照するエンドポイントとロール。作成・更新の応答もここから作る */
export interface LocationRefs {
  endpoints: Map<number, EndpointSummary>;
  roles: Map<number, { name: string }>;
}

/**
 * 発生箇所に指定できるエンドポイントとロールを確かめる。
 * どちらも Finding と同じドメインのもので、この Finding に紐づけ済みなら削除済みでも指定できる。
 * 他の利用者のデータは分割したエンドポイントだけに指定でき、紐づけ済みなら分割を解除した後も指定できる。
 *
 * @returns 指定できないものがあれば、その理由
 */
export async function findLocationRefs(
  db: Db,
  domainId: number,
  locations: readonly LocationInput[],
  findingId?: number,
): Promise<LocationRefs | { error: string }> {
  const linkedTo = (column: SQL) =>
    findingId === undefined
      ? undefined
      : sql`EXISTS (SELECT 1 FROM finding_locations WHERE finding_locations.finding_id = ${findingId} AND ${column})`;
  const [endpointById, roleById] = await Promise.all([
    findUsableEndpoints(
      db,
      domainId,
      locations.map((location) => location.endpointId),
      linkedTo(sql`finding_locations.endpoint_id = endpoints.id`),
    ),
    findUsableRoles(
      db,
      domainId,
      locations.flatMap(({ roleId }) => (roleId == null ? [] : [roleId])),
      linkedTo(sql`finding_locations.role_id = domain_roles.id`),
    ),
  ]);
  if (!endpointById) return { error: LOCATION_ENDPOINT_NOT_FOUND };
  if (!roleById) return { error: LOCATION_ROLE_NOT_FOUND };
  if (!(await othersAreSplit(db, locations, findingId))) return { error: LOCATION_NOT_SPLIT };
  return { endpoints: endpointById, roles: roleById };
}

/**
 * 他の利用者のデータの発生箇所が、分割したエンドポイントか、この Finding に同じロールで紐づけ済みのものだけか。
 * 確かめてから保存するまでに分割を解除された場合は、保存の batch の splitEndpointsOfOtherLocations で分割し直す
 */
async function othersAreSplit(
  db: Db,
  locations: readonly LocationInput[],
  findingId?: number,
): Promise<boolean> {
  const cells = [
    ...new Map(
      locations.flatMap(({ endpointId, roleId, target }) =>
        roleId !== null && target === AuthzTarget.OTHER
          ? [[`${endpointId}:${roleId}`, [endpointId, roleId]] as const]
          : [],
      ),
    ).values(),
  ];
  if (cells.length === 0) return true;
  const linked =
    findingId === undefined
      ? sql`0`
      : sql`EXISTS (SELECT 1 FROM finding_locations WHERE finding_locations.finding_id = ${findingId} AND finding_locations.endpoint_id = cells.value ->> 0 AND finding_locations.role_id = cells.value ->> 1 AND finding_locations.target = 'OTHER')`;
  const usable = await db.all<{ id: number }>(sql`
    SELECT 1 AS id FROM json_each(${JSON.stringify(cells)}) AS cells
    WHERE EXISTS (SELECT 1 FROM ${authzSplitEndpoints} WHERE ${authzSplitEndpoints.endpointId} = cells.value ->> 0)
      OR ${linked}
  `);
  return usable.length === cells.length;
}

/** 入力と検証済みのエンドポイントから応答の形を作る（保存後に読み直さない） */
export function toFindingLocations(
  locations: readonly LocationInput[],
  refs: LocationRefs,
  domainUrl: string | null,
): FindingLocation[] {
  const fallbackOrigin = domainOrigin(domainUrl);
  return locations.map(({ endpointId, parameter, roleId, target }) => {
    const endpoint = refs.endpoints.get(endpointId);
    if (!endpoint) {
      throw new Error(`発生箇所のエンドポイント ${endpointId} が検証結果にありません`);
    }
    const { method, origin, path } = endpoint;
    let role: FindingLocation["role"] = null;
    if (roleId != null) {
      const name = refs.roles.get(roleId)?.name;
      if (name === undefined) {
        throw new Error(`発生箇所のロール ${roleId} が検証結果にありません`);
      }
      role = { id: roleId, name, target };
    }
    return { endpointId, method, origin: origin || fallbackOrigin, path, parameter, role };
  });
}

/**
 * 条件に合う Finding の発生箇所を、Finding ごとに並び順で。
 * オリジンの補完に使うドメインの URL も JOIN して、1回のクエリで読む。
 * `where` には finding_locations と findings の列を使える。
 *
 * @example
 * // ドメインの報告書: 削除されていない Finding すべて
 * await loadFindingLocations(db, and(eq(findings.domainId, id), eq(findings.deleted, false)));
 */
export async function loadFindingLocations(
  db: Db,
  where: SQL | undefined,
): Promise<Map<number, FindingLocation[]>> {
  const rows = await db
    .select({
      findingId: findingLocations.findingId,
      endpointId: findingLocations.endpointId,
      method: endpoints.method,
      origin: endpoints.origin,
      path: endpoints.path,
      parameter: findingLocations.parameter,
      roleId: domainRoles.id,
      roleName: domainRoles.name,
      target: findingLocations.target,
      domainUrl: domains.url,
    })
    .from(findingLocations)
    .innerJoin(findings, eq(findings.id, findingLocations.findingId))
    .innerJoin(domains, eq(domains.id, findings.domainId))
    .innerJoin(endpoints, eq(endpoints.id, findingLocations.endpointId))
    .leftJoin(domainRoles, eq(domainRoles.id, findingLocations.roleId))
    .where(where)
    .orderBy(
      asc(findingLocations.findingId),
      asc(findingLocations.sortOrder),
      asc(findingLocations.id),
    );

  const byFinding = new Map<number, FindingLocation[]>();
  for (const { findingId, domainUrl, roleId, roleName, target, ...location } of rows) {
    const item = {
      ...location,
      origin: location.origin || domainOrigin(domainUrl),
      role: roleId === null || roleName === null ? null : { id: roleId, name: roleName, target },
    };
    const list = byFinding.get(findingId);
    if (list) {
      list.push(item);
    } else {
      byFinding.set(findingId, [item]);
    }
  }
  return byFinding;
}

export async function loadLocationsOfFinding(
  db: Db,
  findingId: number,
): Promise<FindingLocation[]> {
  const byFinding = await loadFindingLocations(db, eq(findingLocations.findingId, findingId));
  return byFinding.get(findingId) ?? [];
}

/** 保存する列だけの発生箇所。更新履歴のバージョンもこのキーの順で比べる */
export function toStoredLocations(locations: readonly LocationInput[]) {
  return locations.map(({ endpointId, parameter, roleId, target }) => ({
    endpointId,
    parameter,
    roleId,
    target,
  }));
}

/**
 * 発生箇所を入力の順に入れる文。件数に関わらず JSON 1つをバインドする1文にする。
 *
 * @param findingId 作成時は直前の INSERT で作った行の id を引く SQL 式を渡す
 * @param condition 行を入れる条件（更新時の version 一致など）
 */
export function insertFindingLocations(
  db: Db,
  findingId: number | SQL,
  locations: readonly LocationInput[],
  condition?: SQL,
) {
  const payload = JSON.stringify(toStoredLocations(locations));
  // drizzle は表の定義順にすべての列を並べるので、SELECT も同じ順にする（id は NULL で自動採番）。
  // db.run と違い、batch に渡すまで実行されない
  return db.insert(findingLocations).select(sql`
    SELECT NULL, ${findingId}, json_extract(value, '$.endpointId'), json_extract(value, '$.parameter'), key, json_extract(value, '$.roleId'), json_extract(value, '$.target')
    FROM json_each(${payload})
    ${condition ? sql`WHERE ${condition}` : sql``}
  `);
}
