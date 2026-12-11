import type {
  AuthzLinkedFinding,
  AuthzMatrixPageResponse,
  AuthzMatrixResponse,
  EndpointSummary,
} from "@riskarm/shared";
import { and, asc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import {
  authzCells,
  authzSplitEndpoints,
  domainRoles,
  findingLocations,
  findings,
} from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { selectActiveEndpoints } from "../endpoints/query";
import { domainAuthzParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];

/**
 * ロール × エンドポイントの表。
 *
 * @param activeEndpoints 同じドメインのエンドポイントを別の用途でも読むとき、読み直さずに渡す
 */
export async function loadAuthzMatrix(
  db: Db,
  domainId: number,
  activeEndpoints: Promise<EndpointSummary[]> = selectActiveEndpoints(db, domainId),
): Promise<AuthzMatrixResponse> {
  const [roles, endpointRows] = await Promise.all([
    db
      .select({ id: domainRoles.id, name: domainRoles.name, sortOrder: domainRoles.sortOrder })
      .from(domainRoles)
      .where(and(eq(domainRoles.domainId, domainId), eq(domainRoles.deleted, false)))
      .orderBy(asc(domainRoles.sortOrder), asc(domainRoles.id)),
    activeEndpoints,
  ]);

  // authz_cells と authz_split_endpoints は domain_id を持たないため、有効なエンドポイントの ID で主キーを引く。
  // ロールの ID も条件にすると、主キーの (endpoint_id, role_id) の組ごとに索引を探すので、D1 の読み取り行数が
  // エンドポイント数 × ロール数の分だけ増える。エンドポイントで読み、削除済みのロールのセルはここで除く。
  // 分割を解除したエンドポイントの OTHER のセルも返し、表示するかは authzRows で決める
  const endpointIds = endpointRows.map((endpoint) => endpoint.id);
  const [cells, splitRows] = await Promise.all([
    roles.length === 0 || endpointRows.length === 0
      ? []
      : db
          .select({
            endpointId: authzCells.endpointId,
            roleId: authzCells.roleId,
            target: authzCells.target,
            expected: authzCells.expected,
            actual: authzCells.actual,
            note: authzCells.note,
          })
          .from(authzCells)
          .where(inJsonArray(authzCells.endpointId, endpointIds))
          .orderBy(asc(authzCells.endpointId), asc(authzCells.roleId), asc(authzCells.target)),
    endpointRows.length === 0
      ? []
      : db
          .select({ endpointId: authzSplitEndpoints.endpointId })
          .from(authzSplitEndpoints)
          .where(inJsonArray(authzSplitEndpoints.endpointId, endpointIds))
          .orderBy(asc(authzSplitEndpoints.endpointId)),
  ]);

  const roleIds = new Set(roles.map((role) => role.id));
  return {
    roles,
    endpoints: endpointRows,
    cells: cells.filter((cell) => roleIds.has(cell.roleId)),
    splitEndpointIds: splitRows.map((row) => row.endpointId),
  };
}

/**
 * 有効なロールのセルに発生箇所で紐づけた、削除されていない Finding。
 * role_id の索引で、紐づけのある発生箇所だけを読む。INNER JOIN だと findings.deleted の索引から
 * 全ドメインの Finding を読む計画になるので、CROSS JOIN で発生箇所を外側に固定する
 */
async function loadLinkedFindings(
  db: Db,
  roleIds: readonly number[],
): Promise<AuthzLinkedFinding[]> {
  if (roleIds.length === 0) return [];
  const rows = await db
    .selectDistinct({
      endpointId: findingLocations.endpointId,
      roleId: findingLocations.roleId,
      target: findingLocations.target,
      findingId: findings.id,
      title: findings.title,
      status: findings.status,
    })
    .from(findingLocations)
    .crossJoin(findings)
    .where(
      and(
        inJsonArray(findingLocations.roleId, roleIds),
        eq(findings.id, findingLocations.findingId),
        eq(findings.deleted, false),
      ),
    )
    .orderBy(
      asc(findingLocations.endpointId),
      asc(findingLocations.roleId),
      asc(findingLocations.target),
      asc(findings.id),
    );
  return rows.flatMap((row) => (row.roleId === null ? [] : [{ ...row, roleId: row.roleId }]));
}

export const authzMatrixHandler = factory.createHandlers(
  zValidator("param", domainAuthzParamSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");

    if (!(await findReadableDomain(db, domainId, authenticatedUser(c)))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    const matrix = await loadAuthzMatrix(db, domainId);
    const linkedFindings = await loadLinkedFindings(
      db,
      matrix.roles.map((role) => role.id),
    );
    return c.json<AuthzMatrixPageResponse>({ ...matrix, findings: linkedFindings }, 200);
  },
);
