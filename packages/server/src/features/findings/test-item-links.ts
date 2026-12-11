import {
  FINDING_FLOW_NOT_FOUND,
  FINDING_TEST_ITEM_NOT_FOUND,
  type FindingTestItem,
  type findingFlowNotFoundSchema,
  type findingLocationInputSchema,
  type findingTestItemNotFoundSchema,
  PerspectiveTarget,
} from "@riskarm/shared";
import { asc, eq, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import type { AppEnv } from "../../app";
import { endpoints, findingTestItems, flows, perspectives, testItems } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import { checkFlowsToLink } from "./flow-links";

type Db = AppEnv["Variables"]["db"];
type LocationInput = z.output<typeof findingLocationInputSchema>;

// 対象はエンドポイントか遷移フローのどちらか一方なので、両方を LEFT JOIN する
const testItemColumns = {
  id: testItems.id,
  endpointId: testItems.endpointId,
  method: endpoints.method,
  path: endpoints.path,
  flowId: testItems.flowId,
  flowName: flows.name,
  perspective: { id: perspectives.id, title: perspectives.title },
  deleted:
    sql<boolean>`(${testItems.deleted} OR coalesce(${endpoints.deleted}, ${flows.deleted}))`.mapWith(
      Boolean,
    ),
};

interface TestItemRow {
  id: number;
  endpointId: number | null;
  method: string | null;
  path: string | null;
  flowId: number | null;
  flowName: string | null;
  perspective: FindingTestItem["perspective"];
  deleted: boolean;
}

function toFindingTestItem({
  endpointId,
  method,
  path,
  flowId,
  flowName,
  ...item
}: TestItemRow): FindingTestItem {
  if (endpointId !== null && method !== null && path !== null) {
    return { ...item, target: PerspectiveTarget.ENDPOINT, endpointId, method, path };
  }
  if (flowId !== null && flowName !== null) {
    return { ...item, target: PerspectiveTarget.FLOW, flowId, flowName };
  }
  throw new Error(`診断項目 ${item.id} の対象（エンドポイント・遷移フロー）が見つかりません`);
}

/**
 * 紐づける診断項目を確かめる。Finding と同じドメインのもので、
 * この Finding に紐づけ済みなら、診断項目やエンドポイントが削除された後も指定できる。
 *
 * @returns 紐づけられない ID（入力の順）か、新しく紐づける項目（入力の順）
 */
export async function checkTestItemsToLink(
  db: Db,
  domainId: number,
  testItemIds: readonly number[],
  findingId?: number,
): Promise<{ missingIds: number[] } | { newlyLinked: FindingTestItem[] }> {
  if (testItemIds.length === 0) return { newlyLinked: [] };
  const rows = await db
    .select({
      ...testItemColumns,
      domainId: testItems.domainId,
      // 選択列の中では drizzle が列名から表名を外すので、表名付きで書く
      linked:
        findingId === undefined
          ? sql<boolean>`0`.mapWith(Boolean)
          : sql<boolean>`EXISTS (SELECT 1 FROM finding_test_items WHERE finding_test_items.finding_id = ${findingId} AND finding_test_items.test_item_id = test_items.id)`.mapWith(
              Boolean,
            ),
    })
    .from(testItems)
    .leftJoin(endpoints, eq(endpoints.id, testItems.endpointId))
    .leftJoin(flows, eq(flows.id, testItems.flowId))
    .innerJoin(perspectives, eq(perspectives.id, testItems.perspectiveId))
    .where(inJsonArray(testItems.id, testItemIds));
  const usable = new Map(
    rows
      .filter((row) => row.domainId === domainId && (!row.deleted || row.linked))
      .map((row) => [row.id, row]),
  );
  const missingIds = testItemIds.filter((id) => !usable.has(id));
  if (missingIds.length > 0) return { missingIds };
  return {
    newlyLinked: testItemIds.flatMap((id) => {
      const { domainId: _, linked, ...item } = usable.get(id) as (typeof rows)[number];
      return linked ? [] : [toFindingTestItem(item)];
    }),
  };
}

/** Finding に紐づいた診断項目。診断観点の表示順、エンドポイントの順（遷移フローは先頭で名前の順）に並べる */
export function loadTestItemsOfFinding(db: Db, findingId: number): Promise<FindingTestItem[]> {
  return loadTestItems(
    db,
    sql`${testItems.id} IN (SELECT ${findingTestItems.testItemId} FROM ${findingTestItems} WHERE ${findingTestItems.findingId} = ${findingId})`,
  );
}

/** id の診断項目（削除済みも含む）。並びは loadTestItemsOfFinding と同じ。更新履歴のバージョンの表示に使う */
export function loadTestItemsByIds(
  db: Db,
  testItemIds: readonly number[],
): Promise<FindingTestItem[]> {
  if (testItemIds.length === 0) return Promise.resolve([]);
  return loadTestItems(db, inJsonArray(testItems.id, testItemIds));
}

async function loadTestItems(db: Db, where: SQL): Promise<FindingTestItem[]> {
  const rows = await db
    .select(testItemColumns)
    .from(testItems)
    .leftJoin(endpoints, eq(endpoints.id, testItems.endpointId))
    .leftJoin(flows, eq(flows.id, testItems.flowId))
    .innerJoin(perspectives, eq(perspectives.id, testItems.perspectiveId))
    .where(where)
    .orderBy(
      asc(perspectives.sortOrder),
      asc(perspectives.id),
      asc(endpoints.path),
      asc(endpoints.method),
      asc(flows.name),
    );
  return rows.map(toFindingTestItem);
}

/**
 * 診断項目のエンドポイントに、ロールの無い発生箇所が無ければ加える。
 * 加えるものが無ければ同じ配列を返す
 */
export function withTestItemLocations(
  locations: readonly LocationInput[],
  items: Iterable<FindingTestItem>,
): readonly LocationInput[] {
  const covered = new Set(locations.filter((l) => l.roleId === null).map((l) => l.endpointId));
  const added: LocationInput[] = [];
  for (const item of items) {
    if (item.target !== PerspectiveTarget.ENDPOINT) continue;
    const { endpointId } = item;
    if (covered.has(endpointId)) continue;
    covered.add(endpointId);
    added.push({ endpointId, parameter: "", roleId: null, target: "OWN" });
  }
  return added.length === 0 ? locations : [...locations, ...added];
}

/**
 * 紐づけを入れる文。件数に関わらず JSON 1つをバインドする1文にする。
 * 確かめた後に削除された診断項目を新しく紐づけようとすると、test_item_id を NULL にして
 * NOT NULL の制約違反で失敗させ、D1 の batch 全体を巻き戻す
 *
 * @param findingId 作成時は直前の INSERT で作った行の id を引く SQL 式を渡す
 * @param alreadyLinkedIds 紐づけ済みの項目。削除された後も残す
 * @param condition 行を入れる条件（更新時の version 一致など）
 */
export function insertFindingTestItems(
  db: Db,
  findingId: number | SQL,
  testItemIds: readonly number[],
  {
    alreadyLinkedIds = [],
    condition,
  }: { alreadyLinkedIds?: readonly number[]; condition?: SQL } = {},
) {
  return db.insert(findingTestItems).select(sql`
    SELECT ${findingId}, CASE WHEN (
      ids.value IN (SELECT value FROM json_each(${JSON.stringify(alreadyLinkedIds)}))
      OR EXISTS (
        SELECT 1 FROM test_items
        LEFT JOIN endpoints ON endpoints.id = test_items.endpoint_id
        LEFT JOIN flows ON flows.id = test_items.flow_id
        WHERE test_items.id = ids.value AND test_items.deleted = 0
          AND coalesce(endpoints.deleted, flows.deleted) = 0
      )
    ) THEN ids.value END
    FROM json_each(${JSON.stringify(testItemIds)}) AS ids
    ${condition ? sql`WHERE ${condition}` : sql``}
  `);
}

type LinkNotFoundBody = z.infer<
  typeof findingTestItemNotFoundSchema | typeof findingFlowNotFoundSchema
>;

/**
 * 紐づけを含む batch が失敗したときに、診断項目と遷移フローを確かめ直す。
 * 確かめた後に削除されたものがあれば 400 の本文を返し、無ければ失敗をそのまま投げ直す
 */
export async function linksDeletedDuringSave(
  db: Db,
  error: unknown,
  {
    domainId,
    testItemIds,
    flowIds,
    findingId,
  }: {
    domainId: number;
    testItemIds: readonly number[];
    flowIds: readonly number[];
    findingId?: number;
  },
): Promise<LinkNotFoundBody> {
  const [testItemCheck, flowCheck] = await Promise.all([
    checkTestItemsToLink(db, domainId, testItemIds, findingId),
    checkFlowsToLink(db, domainId, flowIds, findingId),
  ]);
  const body: LinkNotFoundBody | undefined =
    "missingIds" in testItemCheck
      ? { error: FINDING_TEST_ITEM_NOT_FOUND, testItemIds: testItemCheck.missingIds }
      : "missingIds" in flowCheck
        ? { error: FINDING_FLOW_NOT_FOUND, flowIds: flowCheck.missingIds }
        : undefined;
  if (!body) throw error;
  console.warn(
    "保存の途中で紐づける診断項目か遷移フローが削除されたため、Finding の保存を取り消しました",
    { domainId, findingId, ...body },
    error,
  );
  return body;
}
