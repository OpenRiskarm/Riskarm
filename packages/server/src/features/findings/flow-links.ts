import { type FindingFlow, type FindingTestItem, PerspectiveTarget } from "@riskarm/shared";
import { asc, eq, type SQL, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { findingFlows, findings, flows } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";

type Db = AppEnv["Variables"]["db"];

/**
 * 紐づける遷移フローを確かめる。Finding と同じドメインのもので、
 * この Finding に紐づけ済みなら、遷移フローが削除された後も指定できる。
 *
 * @returns 紐づけられない ID（入力の順）か、遷移フロー（入力の順）と紐づけ済みの ID
 */
export async function checkFlowsToLink(
  db: Db,
  domainId: number,
  flowIds: readonly number[],
  findingId?: number,
): Promise<{ missingIds: number[] } | { flows: FindingFlow[]; alreadyLinkedIds: number[] }> {
  if (flowIds.length === 0) return { flows: [], alreadyLinkedIds: [] };
  // 主キーだけで引き、ドメインと削除の判定はここで行う（findUsableEndpoints と同じ理由）
  const rows = await db
    .select({
      id: flows.id,
      name: flows.name,
      deleted: flows.deleted,
      domainId: flows.domainId,
      // 選択列の中では drizzle が列名から表名を外すので、表名付きで書く
      linked:
        findingId === undefined
          ? sql<boolean>`0`.mapWith(Boolean)
          : sql<boolean>`EXISTS (SELECT 1 FROM finding_flows WHERE finding_flows.finding_id = ${findingId} AND finding_flows.flow_id = flows.id)`.mapWith(
              Boolean,
            ),
    })
    .from(flows)
    .where(inJsonArray(flows.id, flowIds));
  const usable = new Map(
    rows
      .filter((row) => row.domainId === domainId && (!row.deleted || row.linked))
      .map((row) => [row.id, row]),
  );
  const missingIds = flowIds.filter((id) => !usable.has(id));
  if (missingIds.length > 0) return { missingIds };
  const found = flowIds.flatMap((id) => usable.get(id) ?? []);
  return {
    flows: found.map(({ id, name, deleted }) => ({ id, name, deleted })),
    alreadyLinkedIds: found.filter((row) => row.linked).map((row) => row.id),
  };
}

/** Finding に紐づけた遷移フロー。紐づけた順 */
export function loadFlowsOfFinding(db: Db, findingId: number): Promise<FindingFlow[]> {
  return db
    .select({ id: flows.id, name: flows.name, deleted: flows.deleted })
    .from(findingFlows)
    .innerJoin(flows, eq(flows.id, findingFlows.flowId))
    .where(eq(findingFlows.findingId, findingId))
    .orderBy(asc(findingFlows.sortOrder));
}

/** id の遷移フロー（削除済みも含む）を id の順で。更新履歴のバージョンの表示に使う */
export async function loadFlowsByIds(db: Db, flowIds: readonly number[]): Promise<FindingFlow[]> {
  if (flowIds.length === 0) return [];
  const rows = await db
    .select({ id: flows.id, name: flows.name, deleted: flows.deleted })
    .from(flows)
    .where(inJsonArray(flows.id, flowIds));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return flowIds.flatMap((id) => byId.get(id) ?? []);
}

/**
 * 条件に合う Finding に紐づけた遷移フローを、Finding ごとに紐づけた順で。削除された遷移フローも返す。
 * `where` には finding_flows と findings の列を使える（loadFindingLocations と同じ）
 */
export async function loadFindingFlows(
  db: Db,
  where: SQL | undefined,
): Promise<Map<number, FindingFlow[]>> {
  const rows = await db
    .select({
      findingId: findingFlows.findingId,
      id: flows.id,
      name: flows.name,
      deleted: flows.deleted,
    })
    .from(findingFlows)
    .innerJoin(findings, eq(findings.id, findingFlows.findingId))
    .innerJoin(flows, eq(flows.id, findingFlows.flowId))
    .where(where)
    .orderBy(asc(findingFlows.findingId), asc(findingFlows.sortOrder));
  const byFinding = new Map<number, FindingFlow[]>();
  for (const { findingId, ...flow } of rows) {
    const list = byFinding.get(findingId);
    if (list) {
      list.push(flow);
    } else {
      byFinding.set(findingId, [flow]);
    }
  }
  return byFinding;
}

/**
 * 遷移フローの診断項目の遷移フローが無ければ加える。
 * 加えるものが無ければ同じ配列を返す（withTestItemLocations と対になる）
 */
export function withTestItemFlows(
  flowIds: readonly number[],
  items: Iterable<FindingTestItem>,
): readonly number[] {
  const covered = new Set(flowIds);
  const added: number[] = [];
  for (const item of items) {
    if (item.target !== PerspectiveTarget.FLOW || covered.has(item.flowId)) continue;
    covered.add(item.flowId);
    added.push(item.flowId);
  }
  return added.length === 0 ? flowIds : [...flowIds, ...added];
}

/**
 * 紐づけを入れる文。件数に関わらず JSON 1つをバインドする1文にし、並びは入力の順にする。
 * 確かめた後に削除された遷移フローを新しく紐づけようとすると、flow_id を NULL にして
 * NOT NULL の制約違反で失敗させ、D1 の batch 全体を巻き戻す
 *
 * @param findingId 作成時は直前の INSERT で作った行の id を引く SQL 式を渡す
 * @param alreadyLinkedIds 紐づけ済みの遷移フロー。削除された後も残す
 * @param condition 行を入れる条件（更新時の version 一致など）
 */
export function insertFindingFlows(
  db: Db,
  findingId: number | SQL,
  flowIds: readonly number[],
  {
    alreadyLinkedIds = [],
    condition,
  }: { alreadyLinkedIds?: readonly number[]; condition?: SQL } = {},
) {
  return db.insert(findingFlows).select(sql`
    SELECT ${findingId}, CASE WHEN (
      ids.value IN (SELECT value FROM json_each(${JSON.stringify(alreadyLinkedIds)}))
      OR EXISTS (SELECT 1 FROM flows WHERE flows.id = ids.value AND flows.deleted = 0)
    ) THEN ids.value END, ids.key
    FROM json_each(${JSON.stringify(flowIds)}) AS ids
    ${condition ? sql`WHERE ${condition}` : sql``}
  `);
}
