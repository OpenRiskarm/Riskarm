import {
  type SyncRow,
  type SyncRowKind,
  type SyncRowsResponse,
  syncRowsQuerySchema,
} from "@riskarm/shared";
import { and, eq, gt, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import {
  attributes,
  authzCells,
  authzSplitEndpoints,
  domainCredentials,
  domainCredentialUsers,
  domainRoles,
  domains,
  endpoints,
  flowSteps,
  flows,
  perspectives,
  scanRunEndpoints,
  scanRunFiles,
  scanRuns,
  type TestItem,
  testItems,
} from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { perspectiveColumns } from "../perspectives/query";
import { syncVisible } from "./visibility";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];

/**
 * 削除されていない行の条件。単項の + で deleted を含む索引を使わせず、主キーの範囲（after）で読ませる
 * （索引を使うと、索引と表の両方を読むので読み取る行数が 2 倍になる）
 */
const notDeleted = (column: SQLWrapper): SQL => sql`+${column} = 0`;

/** 子の行を、並び順を保った JSON の配列で読む式（副問い合わせで並べてから集める） */
const jsonArray = (subquery: SQL) =>
  sql<string>`(SELECT json_group_array(json(item)) FROM (${subquery}))`.mapWith(
    (value: string) => JSON.parse(value) as unknown[],
  );
const jsonValues = (subquery: SQL) =>
  sql<string>`(SELECT json_group_array(item) FROM (${subquery}))`.mapWith(
    (value: string) => JSON.parse(value) as unknown[],
  );

const authzRowId = sql<number>`${authzCells}.rowid`;

/**
 * 種類ごとの読み方。after より後の行を主キーの順に limit 件読む。
 * 削除済みの行は返さない（同期の API はファイルの有無で削除を表す）。削除済みのドメインの配下は、呼び出し側が除く。
 * 他の行への参照は ID のまま返し、表示名を引かない
 */
/** 読んだ行。hidden は、属する行（エンドポイントなど）が削除済みで返さない行 */
type ReadRow = SyncRow & { hidden?: boolean };

/**
 * ids のうち、削除済みの行の ID。ページに出た ID だけを主キーで引く。
 * 行ごとに結合や副問い合わせで確かめると、読み取る行数が行の数だけ増える
 */
async function deletedIds(
  db: Db,
  table: typeof endpoints | typeof flows | typeof domainRoles,
  ids: Iterable<number | null>,
): Promise<Set<number>> {
  const unique = [...new Set(ids)].filter((id) => id !== null);
  if (unique.length === 0) return new Set();
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(inJsonArray(table.id, unique), sql`+${table.deleted} = 1`));
  return new Set(rows.map((row) => row.id));
}

/** 一覧や詳細の API と同じく、削除済みのエンドポイントと遷移フローの診断項目は hidden にする */
function testItemRows(
  items: TestItem[],
  [deletedEndpoints, deletedFlows]: [Set<number>, Set<number>],
): ReadRow[] {
  return items.map(({ id, domainId, version, ...item }) => ({
    id,
    domainId,
    version,
    hidden:
      deletedEndpoints.has(item.endpointId as number) || deletedFlows.has(item.flowId as number),
    data: {
      endpointId: item.endpointId,
      flowId: item.flowId,
      perspectiveId: item.perspectiveId,
      progress: item.progress,
      result: item.result,
      assigneeUserId: item.assigneeUserId,
      note: item.note,
    },
  }));
}

const readers: Record<SyncRowKind, (db: Db, after: number, limit: number) => Promise<ReadRow[]>> = {
  // OWN と OTHER に分けたかは、ページに出た ID だけを主キーで引く
  endpoints: async (db, after, limit) => {
    const rows = await db
      .select()
      .from(endpoints)
      .where(and(gt(endpoints.id, after), notDeleted(endpoints.deleted)))
      .orderBy(endpoints.id)
      .limit(limit);
    const split =
      rows.length === 0
        ? []
        : await db
            .select({ endpointId: authzSplitEndpoints.endpointId })
            .from(authzSplitEndpoints)
            .where(
              inJsonArray(
                authzSplitEndpoints.endpointId,
                rows.map((row) => row.id),
              ),
            );
    const splitIds = new Set(split.map((row) => row.endpointId));
    return rows.map(
      ({
        id,
        domainId,
        version,
        origin,
        method,
        path,
        description,
        parameters,
        source,
        assigneeUserId,
      }) => ({
        id,
        domainId,
        version,
        data: {
          origin,
          method,
          path,
          description,
          parameters,
          source,
          assigneeUserId,
          authzSplit: splitIds.has(id),
        },
      }),
    );
  },

  flows: async (db, after, limit) =>
    (
      await db
        .select({
          flow: flows,
          steps: jsonArray(
            sql`SELECT json_object('content', ${flowSteps.content}, 'endpointId', ${flowSteps.endpointId}, 'roleId', ${flowSteps.roleId}) AS item FROM ${flowSteps} WHERE ${flowSteps.flowId} = ${flows.id} ORDER BY ${flowSteps.sortOrder}, ${flowSteps.id}`,
          ),
        })
        .from(flows)
        .where(and(gt(flows.id, after), notDeleted(flows.deleted)))
        .orderBy(flows.id)
        .limit(limit)
    ).map(({ flow: { id, domainId, version, name, description }, steps }) => ({
      id,
      domainId,
      version,
      data: { name, description, steps },
    })),

  "test-items": async (db, after, limit) => {
    const items = await db
      .select()
      .from(testItems)
      .where(and(gt(testItems.id, after), notDeleted(testItems.deleted)))
      .orderBy(testItems.id)
      .limit(limit);
    return testItemRows(
      items,
      await Promise.all([
        deletedIds(
          db,
          endpoints,
          items.map((item) => item.endpointId),
        ),
        deletedIds(
          db,
          flows,
          items.map((item) => item.flowId),
        ),
      ]),
    );
  },

  roles: async (db, after, limit) =>
    (
      await db
        .select()
        .from(domainRoles)
        .where(and(gt(domainRoles.id, after), notDeleted(domainRoles.deleted)))
        .orderBy(domainRoles.id)
        .limit(limit)
    ).map(({ id, domainId, version, name, sortOrder }) => ({
      id,
      domainId,
      version,
      data: { name, sortOrder },
    })),

  // セルは ID を持たないので、行の位置（rowid）の順に読む。
  // 所属するドメインと、エンドポイントとロールの削除は、ページに出た ID だけを後から引く
  "authz-cells": async (db, after, limit) => {
    const cells = await db
      .select({ rowId: authzRowId, cell: authzCells })
      .from(authzCells)
      .where(gt(authzRowId, after))
      .orderBy(authzRowId)
      .limit(limit);
    const endpointIds = [...new Set(cells.map(({ cell }) => cell.endpointId))];
    const [cellEndpoints, deletedRoles] = await Promise.all([
      endpointIds.length === 0
        ? []
        : db
            .select({ id: endpoints.id, domainId: endpoints.domainId, deleted: endpoints.deleted })
            .from(endpoints)
            .where(inJsonArray(endpoints.id, endpointIds)),
      deletedIds(
        db,
        domainRoles,
        cells.map(({ cell }) => cell.roleId),
      ),
    ]);
    const endpointById = new Map(cellEndpoints.map((endpoint) => [endpoint.id, endpoint]));
    return cells.map(
      ({ rowId, cell: { endpointId, roleId, target, expected, actual, note, version } }) => {
        const endpoint = endpointById.get(endpointId);
        return {
          id: rowId,
          domainId: endpoint?.domainId,
          hidden: !endpoint || endpoint.deleted || deletedRoles.has(roleId),
          version,
          data: { endpointId, roleId, target, expected, actual, note },
        };
      },
    );
  },

  credentials: async (db, after, limit) =>
    (
      await db
        .select({
          credential: domainCredentials,
          userIds: jsonValues(
            sql`SELECT ${domainCredentialUsers.userId} AS item FROM ${domainCredentialUsers} WHERE ${domainCredentialUsers.credentialId} = ${domainCredentials.id} ORDER BY ${domainCredentialUsers.userId}`,
          ),
        })
        .from(domainCredentials)
        .where(and(gt(domainCredentials.id, after)))
        .orderBy(domainCredentials.id)
        .limit(limit)
    ).map(
      ({ credential: { id, domainId, version, username, password, note, roleId }, userIds }) => ({
        id,
        domainId,
        version,
        data: { username, password, note, roleId, userIds },
      }),
    ),

  "scan-runs": async (db, after, limit) =>
    (
      await db
        .select({
          run: scanRuns,
          endpointIds: jsonValues(
            sql`SELECT ${scanRunEndpoints.endpointId} AS item FROM ${scanRunEndpoints} WHERE ${scanRunEndpoints.scanRunId} = ${scanRuns.id} ORDER BY ${scanRunEndpoints.endpointId}`,
          ),
          files: jsonArray(
            sql`SELECT json_object('id', ${scanRunFiles.id}, 'filename', ${scanRunFiles.filename}, 'size', ${scanRunFiles.size}) AS item FROM ${scanRunFiles} WHERE ${scanRunFiles.scanRunId} = ${scanRuns.id} ORDER BY ${scanRunFiles.id}`,
          ),
        })
        .from(scanRuns)
        .where(and(gt(scanRuns.id, after)))
        .orderBy(scanRuns.id)
        .limit(limit)
    ).map(({ run: { id, domainId, version, ...run }, endpointIds, files }) => ({
      id,
      domainId,
      version,
      data: {
        tool: run.tool,
        command: run.command,
        note: run.note,
        executedAt: run.executedAt,
        endpointIds,
        createdByUserId: run.createdByUserId,
        files,
      },
    })),

  // グローバルの診断観点と、削除されていないドメインの診断観点
  perspectives: async (db, after, limit) =>
    (
      await db
        // 既定のテンプレートは画面の API と同じく、削除済みなら未設定として返す
        .select(perspectiveColumns)
        .from(perspectives)
        .where(and(gt(perspectives.id, after), notDeleted(perspectives.deleted)))
        .orderBy(perspectives.id)
        .limit(limit)
    ).map(
      ({
        id,
        deleted: _deleted,
        deletedAt: _deletedAt,
        createdAt: _c,
        updatedAt: _u,
        version,
        ...data
      }) => ({
        id,
        version,
        data,
      }),
    ),

  attributes: async (db, after, limit) =>
    (
      await db
        .select({ id: attributes.id, version: attributes.version, name: attributes.name })
        .from(attributes)
        .where(gt(attributes.id, after))
        .orderBy(attributes.id)
        .limit(limit)
    ).map(({ id, version, name }) => ({ id, version, data: { name } })),
};

/** 読んだ行のうち見えるものと、続きを読む位置。除いた行があっても、読んだ最後の行から続きを読ませる */
function toPage(rows: ReadRow[], limit: number, visible: (row: ReadRow) => boolean) {
  return {
    items: rows
      .filter((row) => !row.hidden && visible(row))
      .map(({ hidden: _hidden, ...row }) => row),
    next: rows.length === limit ? (rows.at(-1)?.id ?? null) : null,
  };
}

/**
 * ドメインの診断項目を、索引 (domain_id, deleted, perspective_id) の順（診断観点と ID の順）に読む。
 * 主キーの順にすると、ページごとにドメインの全項目を読んで並べ替える。削除済みのドメインは診断項目を読まない。
 * 前のページの診断観点の残りと、その後の診断観点を分けて読む。(perspective_id, id) > (?, ?) の 1 文では、
 * 索引を診断観点の先頭から読むので、ページごとに同じ診断観点の読んだ行をもう一度読む。
 * 削除済みのエンドポイントと遷移フローは、ドメインの索引で削除済みのものだけを読む。
 * 1 ページにドメインのほぼすべてのエンドポイントが出るので、ページに出た ID で引くと、ID の数だけ読み取りの行数が増える
 */
async function readDomainTestItems(
  db: Db,
  domainId: number,
  after: number,
  afterPerspectiveId: number,
  limit: number,
): Promise<SyncRowsResponse> {
  const [domain] = await db
    .select({ id: domains.id })
    .from(domains)
    .where(and(eq(domains.id, domainId), syncVisible.domain));
  if (!domain) return { items: [], next: null };
  const ofDomain = and(eq(testItems.domainId, domainId), eq(testItems.deleted, false));
  const rest = await db
    .select()
    .from(testItems)
    .where(and(ofDomain, eq(testItems.perspectiveId, afterPerspectiveId), gt(testItems.id, after)))
    .orderBy(testItems.id)
    .limit(limit);
  const following =
    rest.length === limit
      ? []
      : await db
          .select()
          .from(testItems)
          .where(and(ofDomain, gt(testItems.perspectiveId, afterPerspectiveId)))
          .orderBy(testItems.perspectiveId, testItems.id)
          .limit(limit - rest.length);
  const deletedOf = async (table: typeof endpoints | typeof flows) =>
    new Set(
      (
        await db
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.domainId, domainId), eq(table.deleted, true)))
      ).map((row) => row.id),
    );
  const rows = testItemRows(
    [...rest, ...following],
    await Promise.all([deletedOf(endpoints), deletedOf(flows)]),
  );
  const page = toPage(rows, limit, () => true);
  return page.next === null
    ? page
    : { ...page, nextPerspectiveId: rows.at(-1)?.data.perspectiveId as number };
}

/**
 * バージョンの記録を持たない種類の行を、主キーの順に返す（GET /api/sync/endpoints など）。
 * 削除済みのドメインの配下は、読んだ後に除く。行ごとにドメインを引く条件にすると、読み取る行数が 2 倍になる
 * （削除済みのドメインの ID は、索引だけを読む 1 回の問い合わせで得られる）
 */
export function syncRowsHandler(kind: SyncRowKind) {
  return factory.createHandlers(zValidator("query", syncRowsQuerySchema), async (c) => {
    const db = c.get("db");
    const { after, limit, domainId, afterPerspectiveId } = c.req.valid("query");
    if (domainId !== undefined) {
      if (kind !== "test-items") {
        return c.json({ error: "domainId は test-items にだけ指定できます" }, 400);
      }
      return c.json<SyncRowsResponse>(
        await readDomainTestItems(db, domainId, after, afterPerspectiveId ?? 0, limit),
        200,
      );
    }
    const [rows, deletedDomains] = await Promise.all([
      readers[kind](db, after, limit),
      db.select({ id: domains.id }).from(domains).where(eq(domains.deleted, true)),
    ]);
    const deletedDomainIds = new Set(deletedDomains.map((domain) => domain.id));
    // 診断観点は、ドメインに属するものだけが data に domainId を持つ
    const domainOf = (row: SyncRow) => row.domainId ?? row.data.domainId;
    return c.json<SyncRowsResponse>(
      toPage(rows, limit, (row) => !deletedDomainIds.has(domainOf(row) as number)),
      200,
    );
  });
}
