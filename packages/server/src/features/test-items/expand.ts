import {
  appliesToMethod,
  expandTestItemsSchema,
  PerspectiveTarget,
  type TestItemExpandResponse,
  type TestItemSkipReason,
  type TestMatrixCell,
  type TestProgress,
  type TestResult,
} from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { endpoints, flows, perspectives, testItems } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { usableInDomain } from "../perspectives/query";
import { domainTestItemParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];
/** targetId はエンドポイントか遷移フローの ID */
type Pair = [targetId: number, perspectiveId: number];
type Skipped = TestItemExpandResponse["skipped"][number];

const pairKey = (targetId: number, perspectiveId: number) => `${targetId}:${perspectiveId}`;

function missingIds(requested: number[], found: { id: number }[]): number[] {
  const foundIds = new Set(found.map((row) => row.id));
  return requested.filter((id) => !foundIds.has(id));
}

/** 対象の種類ごとの読み方と書き方。method は遷移フローには無い */
function targetOf(target: PerspectiveTarget, db: Db, domainId: number, ids: number[]) {
  if (target === PerspectiveTarget.ENDPOINT) {
    return {
      column: testItems.endpointId,
      noun: "エンドポイント",
      rows: db
        .select({ id: endpoints.id, method: endpoints.method })
        .from(endpoints)
        .where(
          and(
            eq(endpoints.domainId, domainId),
            eq(endpoints.deleted, false),
            inJsonArray(endpoints.id, ids),
          ),
        ),
      toSkipped: (
        targetId: number,
        perspectiveId: number,
        reason: TestItemSkipReason,
      ): Skipped => ({
        endpointId: targetId,
        perspectiveId,
        reason,
      }),
    };
  }
  return {
    column: testItems.flowId,
    noun: "遷移フロー",
    rows: db
      .select({ id: flows.id, method: sql<null>`NULL` })
      .from(flows)
      .where(
        and(eq(flows.domainId, domainId), eq(flows.deleted, false), inJsonArray(flows.id, ids)),
      ),
    toSkipped: (targetId: number, perspectiveId: number, reason: TestItemSkipReason): Skipped => ({
      flowId: targetId,
      perspectiveId,
      // 遷移フローには対象メソッドの判定が無いので method にはならない
      reason: reason as Exclude<TestItemSkipReason, "method">,
    }),
  };
}

type Target = ReturnType<typeof targetOf>;

/**
 * 選んだエンドポイントか遷移フローと、診断観点の組み合わせで診断項目を作る。
 * 診断観点は対象と同じ target のものだけを受け付ける。
 * 診断観点の対象メソッドに合わない組み合わせと、作成済み（削除済みを含む）の組み合わせは作らず skipped で返す。
 */
export const expandTestItemsHandler = factory.createHandlers(
  zValidator("param", domainTestItemParamSchema),
  zValidator("json", expandTestItemsSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { endpointIds, flowIds, perspectiveIds } = c.req.valid("json");
    // どちらか一方だけがあることはスキーマで確かめている
    const [targetKind, targetIds] = endpointIds
      ? [PerspectiveTarget.ENDPOINT, endpointIds]
      : [PerspectiveTarget.FLOW, flowIds ?? []];

    if (!(await findActiveDomain(db, domainId))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    // ドメインの一致はここで確かめる。INSERT はこの結果から作った組み合わせだけを入れる
    const target = targetOf(targetKind, db, domainId, targetIds);
    const [targetRows, perspectiveRows] = await Promise.all([
      target.rows,
      db
        .select({ id: perspectives.id, appliesToMethods: perspectives.appliesToMethods })
        .from(perspectives)
        .where(
          and(
            eq(perspectives.deleted, false),
            // 対象の種類が違う診断観点と、ほかのドメイン固有の診断観点は無いものとして扱う
            eq(perspectives.target, targetKind),
            usableInDomain(domainId),
            inJsonArray(perspectives.id, perspectiveIds),
          ),
        ),
    ]);

    const missingTargets = missingIds(targetIds, targetRows);
    if (missingTargets.length > 0) {
      return c.json(
        { error: `このドメインに有効な${target.noun}がありません: ${missingTargets.join(", ")}` },
        400,
      );
    }
    const missingPerspectives = missingIds(perspectiveIds, perspectiveRows);
    if (missingPerspectives.length > 0) {
      return c.json(
        {
          error: `このドメインで${target.noun}に使える有効な診断観点がありません: ${missingPerspectives.join(", ")}`,
        },
        400,
      );
    }

    const methodOf = new Map(targetRows.map((row) => [row.id, row.method]));
    const methodsOf = new Map(perspectiveRows.map((row) => [row.id, row.appliesToMethods]));
    // 応答は入力の順（対象 → 診断観点）に並べる
    const inputOrder = new Map<string, number>();
    const candidates: Pair[] = [];
    const skipped: { pair: Pair; reason: TestItemSkipReason }[] = [];
    for (const targetId of targetIds) {
      for (const perspectiveId of perspectiveIds) {
        inputOrder.set(pairKey(targetId, perspectiveId), inputOrder.size);
        const method = methodOf.get(targetId);
        if (method != null && !appliesToMethod(methodsOf.get(perspectiveId) ?? [], method)) {
          skipped.push({ pair: [targetId, perspectiveId], reason: "method" });
        } else {
          candidates.push([targetId, perspectiveId]);
        }
      }
    }

    const created =
      candidates.length > 0 ? await insertPairs(db, domainId, target, candidates) : [];

    const createdKeys = new Set(
      created.map(([, targetId, perspectiveId]) => pairKey(targetId, perspectiveId)),
    );
    const conflicted = candidates.filter(([t, p]) => !createdKeys.has(pairKey(t, p)));
    if (conflicted.length > 0) {
      const reasons = await findConflictReasons(db, target, conflicted);
      for (const pair of conflicted) {
        skipped.push({ pair, reason: reasons.get(pairKey(...pair)) ?? "exists" });
      }
    }

    const byInputOrder = (a: Pair, b: Pair) =>
      (inputOrder.get(pairKey(...a)) ?? 0) - (inputOrder.get(pairKey(...b)) ?? 0);
    created.sort((a, b) => byInputOrder([a[1], a[2]], [b[1], b[2]]));
    skipped.sort((a, b) => byInputOrder(a.pair, b.pair));

    return c.json<TestItemExpandResponse>(
      {
        created,
        skipped: skipped.map(({ pair, reason }) => target.toSkipped(...pair, reason)),
      },
      201,
    );
  },
);

/**
 * 組み合わせを JSON 1つでバインドし、件数に関わらず1文で作る（D1 のバインド上限は100）。
 * 既存の組み合わせは対象と診断観点の一意索引に当たって作られず、RETURNING に出ない。
 * 対象ごとの一意索引は部分索引だが、対象を書かない ON CONFLICT DO NOTHING はそれにも効く。
 * `WHERE true` は INSERT…SELECT と ON CONFLICT の構文の曖昧さを解くために必要。
 */
async function insertPairs(
  db: Db,
  domainId: number,
  target: Target,
  pairs: Pair[],
): Promise<TestMatrixCell[]> {
  const now = new Date().toISOString();
  const column = sql.identifier(target.column.name);
  const rows = await db.all<{
    id: number;
    target_id: number;
    perspective_id: number;
    progress: TestProgress;
    result: TestResult;
    assignee_user_id: number | null;
  }>(sql`
    INSERT INTO test_items (domain_id, ${column}, perspective_id, created_at, updated_at)
    SELECT ${domainId}, json_extract(value, '$[0]'), json_extract(value, '$[1]'), ${now}, ${now}
    FROM json_each(${JSON.stringify(pairs)})
    WHERE true
    ON CONFLICT DO NOTHING
    RETURNING id, ${column} AS target_id, perspective_id, progress, result, assignee_user_id
  `);
  return rows.map((row) => [
    row.id,
    row.target_id,
    row.perspective_id,
    row.progress,
    row.result,
    row.assignee_user_id,
  ]);
}

/** 作られなかった組み合わせが、有効な項目と削除済みの項目のどちらに当たったか */
async function findConflictReasons(
  db: Db,
  target: Target,
  pairs: Pair[],
): Promise<Map<string, TestItemSkipReason>> {
  const rows = await db
    .select({
      targetId: target.column,
      perspectiveId: testItems.perspectiveId,
      deleted: testItems.deleted,
    })
    .from(testItems)
    .where(
      and(
        inJsonArray(target.column, [...new Set(pairs.map(([t]) => t))]),
        inJsonArray(testItems.perspectiveId, [...new Set(pairs.map(([, p]) => p))]),
      ),
    );
  return new Map(
    rows.map((row) => [
      pairKey(row.targetId ?? 0, row.perspectiveId),
      row.deleted ? "deleted" : "exists",
    ]),
  );
}
