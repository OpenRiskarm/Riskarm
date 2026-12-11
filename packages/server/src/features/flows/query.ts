import {
  D1_MAX_VALUE_BYTES,
  type FlowResponse,
  type FlowStep,
  type flowStepInputSchema,
} from "@riskarm/shared";
import { asc, eq, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import type { AppEnv, SafeUser } from "../../app";
import { domainRoles, domains, endpoints, flowSteps, flows } from "../../db/schema";
import { d1ValueTooLargeError } from "../../shared/import-limit";
import { inJsonArray } from "../../shared/json-each";
import { findUsableRoles } from "../authz/query";
import { domainOrigin, findUsableEndpoints } from "../endpoints/query";

type Db = AppEnv["Variables"]["db"];
type FlowRow = typeof flows.$inferSelect;
type StepInput = z.output<typeof flowStepInputSchema>;

export const FLOW_STEP_ENDPOINT_NOT_FOUND = "ステップのエンドポイントが見つかりません";
export const FLOW_STEP_ROLE_NOT_FOUND = "ステップのロールが見つかりません";

/** 遷移フローと、表示と権限の判定に使うドメインの値 */
export async function findFlow(db: Db, id: number) {
  return db
    .select({ flow: flows, domain: { url: domains.url, deleted: domains.deleted } })
    .from(flows)
    .innerJoin(domains, eq(domains.id, flows.domainId))
    .where(eq(flows.id, id))
    .get();
}

/** 一般ユーザーには、削除済みの遷移フローと削除済みドメインの遷移フローを見せない */
export const isVisibleTo = (
  found: { flow: { deleted: boolean }; domain: { deleted: boolean } },
  user: SafeUser,
): boolean => user.isAdmin || (!found.flow.deleted && !found.domain.deleted);

export async function loadFlowResponse(
  db: Db,
  flow: FlowRow,
  domainUrl: string | null,
): Promise<FlowResponse> {
  const stepsByFlow = await loadFlowSteps(db, [flow.id], domainUrl);
  return { ...flow, steps: stepsByFlow.get(flow.id) ?? [] };
}

/**
 * 遷移フローのステップを、遷移フローごとに並び順で。件数に関わらず1回のクエリで読む。
 * 指すエンドポイントとロールは削除済みでも返す
 *
 * @param domainUrl オリジンが空のエンドポイントを補う、遷移フローのドメインの URL
 */
export async function loadFlowSteps(
  db: Db,
  flowIds: readonly number[],
  domainUrl: string | null,
): Promise<Map<number, FlowStep[]>> {
  if (flowIds.length === 0) return new Map();
  const rows = await db
    .select({
      flowId: flowSteps.flowId,
      content: flowSteps.content,
      endpoint: {
        id: endpoints.id,
        method: endpoints.method,
        origin: endpoints.origin,
        path: endpoints.path,
        deleted: endpoints.deleted,
      },
      role: { id: domainRoles.id, name: domainRoles.name, deleted: domainRoles.deleted },
    })
    .from(flowSteps)
    .leftJoin(endpoints, eq(endpoints.id, flowSteps.endpointId))
    .leftJoin(domainRoles, eq(domainRoles.id, flowSteps.roleId))
    .where(inJsonArray(flowSteps.flowId, flowIds))
    .orderBy(asc(flowSteps.flowId), asc(flowSteps.sortOrder));
  const fallbackOrigin = domainOrigin(domainUrl);
  const stepsByFlow = new Map<number, FlowStep[]>();
  for (const { flowId, endpoint, ...step } of rows) {
    const item = {
      ...step,
      endpoint: endpoint && { ...endpoint, origin: endpoint.origin || fallbackOrigin },
    };
    const steps = stepsByFlow.get(flowId);
    if (steps) {
      steps.push(item);
    } else {
      stepsByFlow.set(flowId, [item]);
    }
  }
  return stepsByFlow;
}

/** ステップが参照するエンドポイントとロール。作成・更新の応答もここから作る */
export interface FlowStepRefs {
  endpoints: Map<number, NonNullable<FlowStep["endpoint"]>>;
  roles: Map<number, { name: string; deleted: boolean }>;
}

/**
 * ステップを保存できるか確かめる。エンドポイントとロールは同じドメインのもので、
 * この遷移フローに紐づけ済みなら削除済みでも指定できる。
 *
 * @returns 保存できれば参照先、できなければその理由
 */
export async function validateFlowSteps(
  db: Db,
  domainId: number,
  steps: readonly StepInput[],
  flowId?: number,
): Promise<FlowStepRefs | { error: string }> {
  // ステップは JSON 1つでバインドするので、D1 の値の上限に収まるか先に確かめる
  const tooLarge = d1ValueTooLargeError(
    stepsPayload(steps),
    (bytes) => `ステップの合計が大きすぎます（${bytes}バイト、上限${D1_MAX_VALUE_BYTES}バイト）`,
  );
  if (tooLarge) return { error: tooLarge };

  const linked = (column: SQL) =>
    flowId === undefined
      ? undefined
      : sql`EXISTS (SELECT 1 FROM flow_steps WHERE flow_steps.flow_id = ${flowId} AND ${column})`;
  const [endpointById, roleById] = await Promise.all([
    findUsableEndpoints(
      db,
      domainId,
      steps.flatMap(({ endpointId }) => (endpointId === null ? [] : [endpointId])),
      linked(sql`flow_steps.endpoint_id = endpoints.id`),
    ),
    findUsableRoles(
      db,
      domainId,
      steps.flatMap(({ roleId }) => (roleId === null ? [] : [roleId])),
      linked(sql`flow_steps.role_id = domain_roles.id`),
    ),
  ]);
  if (!endpointById) return { error: FLOW_STEP_ENDPOINT_NOT_FOUND };
  if (!roleById) return { error: FLOW_STEP_ROLE_NOT_FOUND };
  return { endpoints: endpointById, roles: roleById };
}

/** 入力と検証済みの参照先から応答のステップを作る（保存後に読み直さない） */
export function toFlowSteps(
  steps: readonly StepInput[],
  refs: FlowStepRefs,
  domainUrl: string | null,
): FlowStep[] {
  const fallbackOrigin = domainOrigin(domainUrl);
  return steps.map(({ content, endpointId, roleId }) => {
    let endpoint: FlowStep["endpoint"] = null;
    if (endpointId !== null) {
      const found = refs.endpoints.get(endpointId);
      if (!found) {
        throw new Error(`ステップのエンドポイント ${endpointId} が検証結果にありません`);
      }
      endpoint = { ...found, origin: found.origin || fallbackOrigin };
    }
    let role: FlowStep["role"] = null;
    if (roleId !== null) {
      const found = refs.roles.get(roleId);
      if (!found) {
        throw new Error(`ステップのロール ${roleId} が検証結果にありません`);
      }
      role = { id: roleId, ...found };
    }
    return { content, endpoint, role };
  });
}

const stepsPayload = (steps: readonly StepInput[]) =>
  JSON.stringify(steps.map(({ content, endpointId, roleId }) => ({ content, endpointId, roleId })));

/**
 * ステップを入力の順に入れる文。件数に関わらず JSON 1つをバインドする1文にする。
 *
 * @param flowId 作成時は直前の INSERT で作った行の id を引く SQL 式を渡す
 * @param condition 行を入れる条件（更新時の version 一致など）
 */
export function insertFlowSteps(
  db: Db,
  flowId: number | SQL,
  steps: readonly StepInput[],
  condition?: SQL,
) {
  // drizzle は表の定義順にすべての列を並べるので、SELECT も同じ順にする（id は NULL で自動採番）
  return db.insert(flowSteps).select(sql`
    SELECT NULL, ${flowId}, key, json_extract(value, '$.content'), json_extract(value, '$.endpointId'), json_extract(value, '$.roleId')
    FROM json_each(${stepsPayload(steps)})
    ${condition ? sql`WHERE ${condition}` : sql``}
  `);
}
