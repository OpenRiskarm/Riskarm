import type { EndpointSummary, TestMatrixCell, TestMatrixResponse } from "@riskarm/shared";
import { and, asc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { flows, perspectives, testItems } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { selectActiveEndpoints } from "../endpoints/query";
import { domainTestItemParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];

type MatrixPerspective = TestMatrixResponse["perspectives"][number];

/**
 * エンドポイント × 診断観点と、遷移フロー × 診断観点の格子。D1 の行読み取りを抑えるため、
 * 各テーブルを1回ずつ必要な列だけ読み、結合は JS で行う（JOIN で endpoints や flows を読み直さない）。
 *
 * @param activeEndpoints 同じドメインのエンドポイントを別の用途でも読むとき、読み直さずに渡す
 * @param options.excludeDeletedPerspectives 削除済みの診断観点と、そのセルを除く
 * @param options.includeFlows false なら遷移フローを読まず、遷移フローの格子を空にする
 */
export async function loadTestMatrix(
  db: Db,
  domainId: number,
  activeEndpoints: Promise<EndpointSummary[]> = selectActiveEndpoints(db, domainId),
  options: { excludeDeletedPerspectives?: boolean; includeFlows?: boolean } = {},
): Promise<TestMatrixResponse> {
  const [endpointRows, flowRows, itemRows] = await Promise.all([
    activeEndpoints,
    options.includeFlows === false
      ? []
      : db
          .select({ id: flows.id, name: flows.name })
          .from(flows)
          .where(and(eq(flows.domainId, domainId), eq(flows.deleted, false)))
          .orderBy(asc(flows.id)),
    db
      .select({
        id: testItems.id,
        endpointId: testItems.endpointId,
        flowId: testItems.flowId,
        perspectiveId: testItems.perspectiveId,
        progress: testItems.progress,
        result: testItems.result,
        assigneeUserId: testItems.assigneeUserId,
      })
      .from(testItems)
      .where(and(eq(testItems.domainId, domainId), eq(testItems.deleted, false))),
  ]);
  // 索引 (domain_id, deleted, perspective_id) の順で返るので、id の順は JS で並べる
  // （ORDER BY にすると項目の数だけ並べ替えの行読み取りが増える）
  itemRows.sort((a, b) => a.id - b.id);

  const activeEndpointIds = new Set(endpointRows.map((endpoint) => endpoint.id));
  const activeFlowIds = new Set(flowRows.map((flow) => flow.id));
  const cells: TestMatrixCell[] = [];
  const flowCells: TestMatrixCell[] = [];
  for (const item of itemRows) {
    const cell = (targetId: number): TestMatrixCell => [
      item.id,
      targetId,
      item.perspectiveId,
      item.progress,
      item.result,
      item.assigneeUserId,
    ];
    if (item.endpointId !== null && activeEndpointIds.has(item.endpointId)) {
      cells.push(cell(item.endpointId));
    } else if (item.flowId !== null && activeFlowIds.has(item.flowId)) {
      flowCells.push(cell(item.flowId));
    }
  }

  const perspectiveIds = [
    ...new Set([...cells, ...flowCells].map(([, , perspectiveId]) => perspectiveId)),
  ];
  const perspectiveRows =
    perspectiveIds.length === 0
      ? []
      : await db
          .select({
            id: perspectives.id,
            title: perspectives.title,
            category: perspectives.category,
            sortOrder: perspectives.sortOrder,
          })
          .from(perspectives)
          .where(
            and(
              inJsonArray(perspectives.id, perspectiveIds),
              options.excludeDeletedPerspectives ? eq(perspectives.deleted, false) : undefined,
            ),
          )
          .orderBy(asc(perspectives.sortOrder), asc(perspectives.id));

  /** 格子のセルで使う診断観点（読み込んだ順）と、読み込めた診断観点のセル */
  const columnsOf = (gridCells: TestMatrixCell[]) => {
    const used = new Set(gridCells.map(([, , perspectiveId]) => perspectiveId));
    const columns: MatrixPerspective[] = perspectiveRows.filter((row) => used.has(row.id));
    const loaded = new Set(columns.map((perspective) => perspective.id));
    return {
      columns,
      cells: gridCells.filter(([, , perspectiveId]) => loaded.has(perspectiveId)),
    };
  };
  const endpointGrid = columnsOf(cells);
  const flowGrid = columnsOf(flowCells);
  return {
    endpoints: endpointRows,
    perspectives: endpointGrid.columns,
    cells: endpointGrid.cells,
    flows: flowRows,
    flowPerspectives: flowGrid.columns,
    flowCells: flowGrid.cells,
  };
}

export const testMatrixHandler = factory.createHandlers(
  zValidator("param", domainTestItemParamSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");

    if (!(await findReadableDomain(db, domainId, authenticatedUser(c)))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    return c.json<TestMatrixResponse>(await loadTestMatrix(db, domainId), 200);
  },
);
