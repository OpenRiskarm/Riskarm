import { and, type SQL, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { authzSplitEndpoints, domainRoles } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";

type Db = AppEnv["Variables"]["db"];

/**
 * 指定できるロール（id → 名前と削除済みか）。findUsableEndpoints と同じ規則で、同じドメインのロールに限り、
 * linked に当てはまる（紐づけ済みの）ものは削除済みでも指定できる。1つでも指定できなければ undefined
 */
export async function findUsableRoles(
  db: Db,
  domainId: number,
  roleIds: readonly number[],
  linked: SQL | undefined,
): Promise<Map<number, { name: string; deleted: boolean }> | undefined> {
  const ids = [...new Set(roleIds)];
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      id: domainRoles.id,
      name: domainRoles.name,
      domainId: domainRoles.domainId,
      deleted: domainRoles.deleted,
      linked: linked ?? sql<number>`0`,
    })
    .from(domainRoles)
    .where(inJsonArray(domainRoles.id, ids));
  const usable = rows.filter((row) => row.domainId === domainId && (!row.deleted || row.linked));
  if (usable.length !== ids.length) {
    return undefined;
  }
  return new Map(usable.map(({ id, name, deleted }) => [id, { name, deleted }]));
}

/**
 * 「削除されていない Finding が有効なロールの他の利用者のデータに紐づいていれば、そのエンドポイントは分割している」を保つ文。
 * 分割の解除は紐づけがあると断るが、確かめてから保存するまでに解除された場合や、Finding やロールの復元で
 * 紐づけが戻った場合は、ここで分割し直して表に出す。発生箇所を入れる文と同じ batch の後ろに置く
 *
 * @param locations 対象の発生箇所。finding_locations の finding_id か role_id の条件（索引で引ける列にする）か、
 *   Finding の id の配列（id ごとに finding_id の索引で引く）
 * @example
 * splitEndpointsOfOtherLocations(db, sql`finding_locations.role_id = ${roleId}`);
 * splitEndpointsOfOtherLocations(db, { findingIds: [1, 2] });
 */
export function splitEndpointsOfOtherLocations(
  db: Db,
  locations: SQL | { findingIds: readonly number[] },
) {
  // 配列は CROSS JOIN で json_each を外側に固定する。IN (SELECT … json_each) では配列を 2 回読む
  const [from, where] =
    "findingIds" in locations
      ? [
          sql`json_each(${JSON.stringify(locations.findingIds)}) CROSS JOIN finding_locations ON finding_locations.finding_id = json_each.value`,
          undefined,
        ]
      : [sql`finding_locations`, locations];
  // findings と domain_roles は主キーで引く。deleted に + を付けて deleted の索引を選ばせない（選ぶと行ごとに索引と表の 2 行を読む）
  return db
    .insert(authzSplitEndpoints)
    .select(sql`
      SELECT DISTINCT finding_locations.endpoint_id FROM ${from}
      JOIN findings ON findings.id = finding_locations.finding_id AND +findings.deleted = 0
      JOIN domain_roles ON domain_roles.id = finding_locations.role_id AND +domain_roles.deleted = 0
      WHERE ${and(sql`finding_locations.target = 'OTHER'`, where)}
    `)
    .onConflictDoNothing();
}
