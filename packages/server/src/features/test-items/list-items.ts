import {
  type TestItemListItem,
  type TestItemListResponse,
  testProgressValues,
  testResultValues,
} from "@riskarm/shared";
import { and, asc, eq, isNotNull, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { domains, endpoints, flows, perspectives, testItems, users } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import { assigneeCondition, matchesAny } from "../../shared/list-query";
import { ENDPOINT_ORDER } from "../endpoints/query";
import type { TestItemListQuery } from "./schema";

type Db = AppEnv["Variables"]["db"];
type DomainRef = TestItemListItem["domain"];

/** 一覧の対象。ドメインの診断項目のタブか、ユーザーの担当診断項目 */
export type TestItemListScope =
  | { domain: DomainRef; deletedOnly: boolean }
  | { assigneeUserId: number; includeDeletedDomains: boolean };

/** q が無ければすべて一致。列が複数ならどれかに一致すればよい。照合の意味（ASCII だけ大文字・小文字を区別しない）は matchesAny に任せる */
const matchedColumn = (q: string | undefined, ...columns: SQLWrapper[]) =>
  sql`${matchesAny(q, columns) ?? sql`1`}`.mapWith(Boolean);

/** SQLite の NOCASE と同じく、ASCII の A–Z だけを小文字にする */
const asciiLower = (value: string) => value.replace(/[A-Z]/g, (ch) => ch.toLowerCase());

/**
 * NOCASE で同じ値に同じ順位を付ける。
 * shortcut: JS の比較は UTF-16 単位、SQLite は UTF-8 のバイト順。違うのは U+E000 以降と補助文字の前後だけ
 */
function nocaseRanks(values: Iterable<string>): Map<string, number> {
  const keys = [...new Set([...values].map(asciiLower))].sort();
  const rankOf = new Map(keys.map((key, index) => [key, index]));
  return new Map([...new Set(values)].map((value) => [value, rankOf.get(asciiLower(value)) ?? 0]));
}

const rankOfValue = (values: readonly string[]) =>
  new Map(values.map((value, index) => [value, index]));
const PROGRESS_RANK = rankOfValue(testProgressValues);
const RESULT_RANK = rankOfValue(testResultValues);

const unique = <T>(values: T[]) => [...new Set(values)];

/**
 * 診断項目の一覧（本文 note を除く）を1ページ分返す。
 *
 * D1 は読んだ行数で課金される。項目に endpoints などを結合すると項目の数だけ結合先を読み、
 * `count(*) OVER()` はさらに項目数の2倍を読む（9000 項目のドメインで1ページ 5.4 万行）。
 * そのため各表を1回ずつ読み、結合・条件の判定・ソート・ページングは JS で行う（約 9700 行）。
 *
 * 並びは SQL の一覧と同じ規則: 主キー（desc はこれだけを逆にする。担当なしは常に末尾）
 * → 対象の既定の並び（エンドポイントは ENDPOINT_ORDER、その後に遷移フローを id の順）→ 診断観点の表示順 → id。
 * 対象の主キー（endpoint）では、エンドポイントのパスの後に遷移フローの名前を並べる。
 */
export async function listTestItems(
  db: Db,
  query: TestItemListQuery,
  scope: TestItemListScope,
): Promise<TestItemListResponse> {
  const isDomainScope = "domain" in scope;
  // 対象を指定するときは、domain_id の索引より一意索引 (endpoint_id か flow_id, perspective_id) を使わせる。
  // ドメインの一致は、ドメインのエンドポイント・遷移フローとして読めたかどうかで確かめる
  const scopeCondition: SQL | undefined = isDomainScope
    ? query.endpointId !== undefined || query.flowId !== undefined
      ? undefined
      : eq(testItems.domainId, scope.domain.id)
    : eq(testItems.assigneeUserId, scope.assigneeUserId);

  const items = await db
    .select({
      id: testItems.id,
      domainId: testItems.domainId,
      endpointId: testItems.endpointId,
      flowId: testItems.flowId,
      perspectiveId: testItems.perspectiveId,
      progress: testItems.progress,
      result: testItems.result,
      assigneeUserId: testItems.assigneeUserId,
      version: testItems.version,
      deleted: testItems.deleted,
      deletedAt: testItems.deletedAt,
      createdAt: testItems.createdAt,
      updatedAt: testItems.updatedAt,
    })
    .from(testItems)
    .where(
      and(
        scopeCondition,
        eq(testItems.deleted, isDomainScope && scope.deletedOnly),
        query.progress && eq(testItems.progress, query.progress),
        query.result && eq(testItems.result, query.result),
        assigneeCondition(testItems.assigneeUserId, query.assigneeUserId),
        query.endpointId === undefined ? undefined : eq(testItems.endpointId, query.endpointId),
        query.flowId === undefined ? undefined : eq(testItems.flowId, query.flowId),
        query.target === undefined
          ? undefined
          : isNotNull(query.target === "FLOW" ? testItems.flowId : testItems.endpointId),
        query.domainId === undefined ? undefined : eq(testItems.domainId, query.domainId),
        query.perspectiveId === undefined
          ? undefined
          : eq(testItems.perspectiveId, query.perspectiveId),
      ),
    );

  if (items.length === 0)
    return { items: [], total: 0, page: query.page, pageSize: query.pageSize };

  const endpointIds = unique(items.flatMap((item) => item.endpointId ?? []));
  const flowIds = unique(items.flatMap((item) => item.flowId ?? []));
  const assigneeIds = unique(items.flatMap((item) => item.assigneeUserId ?? []));
  const [endpointRows, flowRows, perspectiveRows, userRows, domainRows] = await Promise.all([
    endpointIds.length === 0
      ? []
      : db
          .select({
            id: endpoints.id,
            method: endpoints.method,
            origin: endpoints.origin,
            path: endpoints.path,
            matched: matchedColumn(query.q, endpoints.path),
            filterMatched: matchedColumn(query.endpoint, endpoints.method, endpoints.path),
          })
          .from(endpoints)
          .where(
            isDomainScope
              ? and(
                  eq(endpoints.domainId, scope.domain.id),
                  // 削除済みの項目の一覧では、削除済みエンドポイントの項目も出す
                  scope.deletedOnly ? undefined : eq(endpoints.deleted, false),
                  query.endpointId === undefined ? undefined : eq(endpoints.id, query.endpointId),
                )
              : and(inJsonArray(endpoints.id, endpointIds), eq(endpoints.deleted, false)),
          )
          .orderBy(...ENDPOINT_ORDER),
    flowIds.length === 0
      ? []
      : db
          .select({
            id: flows.id,
            name: flows.name,
            matched: matchedColumn(query.q, flows.name),
            filterMatched: matchedColumn(query.endpoint, flows.name),
          })
          .from(flows)
          .where(
            isDomainScope
              ? and(
                  eq(flows.domainId, scope.domain.id),
                  // 削除済みの項目の一覧では、削除済みの遷移フローの項目も出す
                  scope.deletedOnly ? undefined : eq(flows.deleted, false),
                  query.flowId === undefined ? undefined : eq(flows.id, query.flowId),
                )
              : and(inJsonArray(flows.id, flowIds), eq(flows.deleted, false)),
          )
          .orderBy(asc(flows.id)),
    db
      .select({
        id: perspectives.id,
        title: perspectives.title,
        category: perspectives.category,
        sortOrder: perspectives.sortOrder,
        matched: matchedColumn(query.q, perspectives.title),
        filterMatched: matchedColumn(query.perspective, perspectives.title),
      })
      .from(perspectives)
      .where(inJsonArray(perspectives.id, unique(items.map((item) => item.perspectiveId)))),
    assigneeIds.length === 0
      ? []
      : db
          .select({
            id: users.id,
            username: users.username,
            filterMatched: matchedColumn(query.assignee, users.username),
          })
          .from(users)
          .where(inJsonArray(users.id, assigneeIds)),
    isDomainScope
      ? [{ ...scope.domain, filterMatched: true }]
      : db
          .select({
            id: domains.id,
            name: domains.name,
            deleted: domains.deleted,
            filterMatched: matchedColumn(query.domain, domains.name),
          })
          .from(domains)
          .where(
            and(
              inJsonArray(domains.id, unique(items.map((item) => item.domainId))),
              scope.includeDeletedDomains ? undefined : eq(domains.deleted, false),
            ),
          ),
  ]);

  // 位置が対象の既定の並びの順位になる。遷移フローはエンドポイントの後
  const endpointById = new Map(endpointRows.map((row, position) => [row.id, { row, position }]));
  const flowById = new Map(
    flowRows.map((row, index) => [row.id, { row, position: endpointRows.length + index }]),
  );
  const pathRank = nocaseRanks(endpointRows.map((row) => row.path));
  const flowNameRank = nocaseRanks(flowRows.map((row) => row.name));
  const perspectiveById = new Map(perspectiveRows.map((row) => [row.id, row]));
  const userById = new Map(userRows.map((row) => [row.id, row]));
  const usernameRank = nocaseRanks(userRows.map((row) => row.username));
  // 同じ名前のドメインでも項目がドメインごとにまとまるよう、名前の後に id で順位を分ける
  const domainNameRank = nocaseRanks(domainRows.map((row) => row.name));
  const domainRank = new Map(
    domainRows
      .toSorted(
        (a, b) =>
          (domainNameRank.get(a.name) ?? 0) - (domainNameRank.get(b.name) ?? 0) || a.id - b.id,
      )
      .map((row, index) => [row.id, index]),
  );
  const domainById = new Map(domainRows.map((row) => [row.id, row]));

  const rows = items.flatMap((item) => {
    const endpoint = item.endpointId === null ? undefined : endpointById.get(item.endpointId);
    const flow = item.flowId === null ? undefined : flowById.get(item.flowId);
    const target = endpoint ?? flow;
    const perspective = perspectiveById.get(item.perspectiveId);
    const domain = domainById.get(item.domainId);
    if (!target || !perspective || !domain) return [];
    if (!target.row.matched && !perspective.matched) return [];
    if (!target.row.filterMatched || !perspective.filterMatched || !domain.filterMatched) {
      return [];
    }
    const assignee = item.assigneeUserId === null ? undefined : userById.get(item.assigneeUserId);
    if (query.assignee && !assignee?.filterMatched) return [];
    const sortKey: Record<TestItemListQuery["sort"], number | string | null> = {
      endpoint: endpoint
        ? (pathRank.get(endpoint.row.path) ?? 0)
        : pathRank.size + (flow ? (flowNameRank.get(flow.row.name) ?? 0) : 0),
      perspective: perspective.sortOrder,
      progress: PROGRESS_RANK.get(item.progress) ?? 0,
      result: RESULT_RANK.get(item.result) ?? 0,
      assignee: assignee ? (usernameRank.get(assignee.username) ?? 0) : null,
      updatedAt: item.updatedAt,
      domain: domainRank.get(domain.id) ?? 0,
    };
    return [
      {
        primary: sortKey[query.sort],
        tiebreak: [target.position, perspective.sortOrder, item.id],
        item: {
          ...item,
          domain: { id: domain.id, name: domain.name, deleted: domain.deleted },
          endpoint: endpoint
            ? { method: endpoint.row.method, origin: endpoint.row.origin, path: endpoint.row.path }
            : null,
          flow: flow ? { name: flow.row.name } : null,
          perspective: {
            title: perspective.title,
            category: perspective.category,
            sortOrder: perspective.sortOrder,
          },
          assignee: assignee ? { id: assignee.id, username: assignee.username } : null,
        },
      },
    ];
  });

  const direction = query.order === "desc" ? -1 : 1;
  rows.sort((a, b) => {
    if (a.primary !== b.primary) {
      // 値の無い行（担当なし）は向きに関わらず末尾
      if (a.primary === null) return 1;
      if (b.primary === null) return -1;
      return (a.primary < b.primary ? -1 : 1) * direction;
    }
    for (let i = 0; i < a.tiebreak.length; i++) {
      if (a.tiebreak[i] !== b.tiebreak[i]) return a.tiebreak[i] - b.tiebreak[i];
    }
    return 0;
  });

  const offset = (query.page - 1) * query.pageSize;
  return {
    items: rows.slice(offset, offset + query.pageSize).map((row) => row.item),
    total: rows.length,
    page: query.page,
    pageSize: query.pageSize,
  };
}
