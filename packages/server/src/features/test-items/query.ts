import type { TestItemDetailResponse } from "@riskarm/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { AppEnv, SafeUser } from "../../app";
import {
  domains,
  endpoints,
  findings,
  findingTestItems,
  flows,
  perspectives,
  testItems,
  users,
} from "../../db/schema";
import { activeDomainExists } from "../domains/query";
import { activeTemplateId } from "../templates/query";

type Db = AppEnv["Variables"]["db"];

/** LEFT JOIN で担当者が無い行は id と名前が null になる */
function toAssignee(id: number | null, username: string | null) {
  return id === null || username === null ? null : { id, username };
}

export async function findTestItemDetail(
  db: Db,
  id: number,
): Promise<TestItemDetailResponse | undefined> {
  const [row] = await db
    .select({
      item: testItems,
      domain: { id: domains.id, name: domains.name, deleted: domains.deleted },
      endpoint: {
        id: endpoints.id,
        method: endpoints.method,
        origin: endpoints.origin,
        path: endpoints.path,
        deleted: endpoints.deleted,
      },
      flow: { id: flows.id, name: flows.name, deleted: flows.deleted },
      perspective: {
        id: perspectives.id,
        title: perspectives.title,
        category: perspectives.category,
        description: perspectives.description,
        procedure: perspectives.procedure,
        remediation: perspectives.remediation,
        references: perspectives.references,
        defaultTemplateId: activeTemplateId(perspectives.defaultTemplateId),
        deleted: perspectives.deleted,
      },
      assigneeId: users.id,
      assigneeName: users.username,
    })
    .from(testItems)
    .innerJoin(domains, eq(testItems.domainId, domains.id))
    .leftJoin(endpoints, eq(testItems.endpointId, endpoints.id))
    .leftJoin(flows, eq(testItems.flowId, flows.id))
    .innerJoin(perspectives, eq(testItems.perspectiveId, perspectives.id))
    .leftJoin(users, eq(testItems.assigneeUserId, users.id))
    .where(eq(testItems.id, id));
  if (!row) return undefined;

  const relatedFindings = await db
    .select({
      id: findings.id,
      title: findings.title,
      status: findings.status,
      riskLevel: findings.riskLevel,
      notFound: findings.notFound,
    })
    .from(findings)
    // 結合にすると、統計の無い SQLite は削除されていない Finding をすべて走査する計画を選ぶ
    .where(
      and(
        inArray(
          findings.id,
          db
            .select({ id: findingTestItems.findingId })
            .from(findingTestItems)
            .where(eq(findingTestItems.testItemId, id)),
        ),
        eq(findings.deleted, false),
      ),
    )
    .orderBy(asc(findings.id));

  const { item, assigneeId, assigneeName, ...relations } = row;
  return { ...item, ...relations, assignee: toAssignee(assigneeId, assigneeName), relatedFindings };
}

/**
 * 項目の対象（エンドポイントか遷移フロー）が削除されていないこと。UPDATE の条件に使う。
 * 主キーで1行だけ引く相関サブクエリにする（`IN (SELECT id … WHERE deleted = 0)` は全エンドポイントの行を読む）
 */
export const hasActiveTarget = sql`CASE WHEN ${testItems.endpointId} IS NOT NULL
  THEN EXISTS (SELECT 1 FROM ${endpoints} WHERE ${endpoints.id} = ${testItems.endpointId} AND ${endpoints.deleted} = 0)
  ELSE EXISTS (SELECT 1 FROM ${flows} WHERE ${flows.id} = ${testItems.flowId} AND ${flows.deleted} = 0) END`;
export const hasActiveDomain = activeDomainExists(testItems.domainId);

/** 一般ユーザーには、削除済みの項目と、削除済みの対象（エンドポイント・遷移フロー）・ドメインの項目を見せない */
export function isVisibleTo(
  detail: {
    deleted: boolean;
    endpoint: { deleted: boolean } | null;
    flow: { deleted: boolean } | null;
    domain: { deleted: boolean };
  },
  user: SafeUser | undefined,
): boolean {
  const targetDeleted = (detail.endpoint ?? detail.flow)?.deleted ?? true;
  return Boolean(user?.isAdmin) || (!detail.deleted && !targetDeleted && !detail.domain.deleted);
}
