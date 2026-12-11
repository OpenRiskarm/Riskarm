import {
  type FindingListQuery,
  type FindingListResponse,
  type FindingLocation,
  type FindingResponse,
  type FindingSortKey,
  feasibilityValues,
  findingStatusValues,
  severityValues,
} from "@riskarm/shared";
import { and, count, desc, eq, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { AppEnv, SafeUser } from "../../app";
import { domains, findings, users } from "../../db/schema";
import {
  caseInsensitive,
  matchesAny,
  orderBy,
  paginate,
  rankSql,
  riskLevelFilter,
  riskRankSql,
  totalCount,
} from "../../shared/list-query";
import { loadFlowsOfFinding } from "./flow-links";
import { loadLocationsOfFinding } from "./locations";
import { loadTestItemsOfFinding } from "./test-item-links";

type Db = AppEnv["Variables"]["db"];

export const FINDING_NOT_FOUND = "Findingが見つかりません";
export const SPECIFIED_USER_NOT_FOUND = "指定されたユーザーが見つかりません";

/**
 * 楽観的ロックの UPDATE の条件。管理者以外は、読んだ後に削除された Finding も更新しない
 *
 * @example
 * db.update(findings).set({ ...changes, version: version + 1 }).where(versionMatchCondition(id, version, user))
 */
export function versionMatchCondition(id: number, version: number, user: SafeUser) {
  return and(
    eq(findings.id, id),
    eq(findings.version, version),
    user.isAdmin ? undefined : eq(findings.deleted, false),
  );
}

/**
 * 担当者・レビュアーに指定するユーザー。id が null（指定の解除）なら null、ユーザーが存在しないときは undefined
 */
export async function findAssignableUser(db: Db, id: number | null) {
  if (id === null) return null;
  return db
    .select({ id: users.id, username: users.username, isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, id))
    .get();
}

const assignedUser = alias(users, "assigned_user");
const reviewerUser = alias(users, "reviewer_user");

export type FindingDetail = NonNullable<Awaited<ReturnType<typeof loadFindingDetail>>>;

/**
 * Finding と、ドメイン・担当者・レビュアーをまとめて読む。
 * 存在しないとき、または管理者以外に対して Finding か親ドメインが削除済みのときは undefined
 */
export async function loadFindingDetail(db: Db, id: number, user: SafeUser | undefined) {
  const [row] = await db
    .select({
      finding: findings,
      domain: { id: domains.id, name: domains.name, url: domains.url, deleted: domains.deleted },
      assignedUser: {
        id: assignedUser.id,
        username: assignedUser.username,
        isAdmin: assignedUser.isAdmin,
      },
      reviewerUser: {
        id: reviewerUser.id,
        username: reviewerUser.username,
        isAdmin: reviewerUser.isAdmin,
      },
    })
    .from(findings)
    .innerJoin(domains, eq(findings.domainId, domains.id))
    .leftJoin(assignedUser, eq(findings.assignedUserId, assignedUser.id))
    .leftJoin(reviewerUser, eq(findings.reviewerUserId, reviewerUser.id))
    .where(eq(findings.id, id));
  if (!row || (!user?.isAdmin && (row.finding.deleted || row.domain.deleted))) {
    return undefined;
  }
  return row;
}

type FindingLinks = Pick<FindingResponse, "locations" | "testItems" | "flows">;

/** 発生箇所と紐づけ（診断項目・遷移フロー）。Finding の行とは別に、同じ id で並列に読める */
export async function loadFindingLinks(
  db: Db,
  id: number,
  locations?: FindingLocation[],
): Promise<FindingLinks> {
  const [loadedLocations, testItems, flows] = await Promise.all([
    locations ?? loadLocationsOfFinding(db, id),
    loadTestItemsOfFinding(db, id),
    loadFlowsOfFinding(db, id),
  ]);
  return { locations: loadedLocations, testItems, flows };
}

/** 詳細の応答。発生箇所と紐づけは呼び出し側で読む（取得の API は詳細と並列に読むため） */
export function toFindingResponse(
  { finding, domain, assignedUser, reviewerUser }: FindingDetail,
  links: FindingLinks,
): FindingResponse {
  return {
    ...finding,
    ...links,
    domain: { id: domain.id, name: domain.name, deleted: domain.deleted },
    assignedUser,
    reviewerUser,
  };
}

/** 更新の後の応答。発生箇所を省略すると DB から読む */
export async function loadFindingResponse(
  db: Db,
  detail: FindingDetail,
  locations?: FindingLocation[],
): Promise<FindingResponse> {
  return toFindingResponse(detail, await loadFindingLinks(db, detail.finding.id, locations));
}

const SORT_EXPRESSIONS: Record<FindingSortKey, SQLWrapper> = {
  id: findings.id,
  title: caseInsensitive(findings.title),
  domain: caseInsensitive(domains.name),
  riskLevel: riskRankSql(findings.notFound, findings.riskLevel),
  severity: rankSql(findings.severity, severityValues),
  feasibility: rankSql(findings.feasibility, feasibilityValues),
  assignee: caseInsensitive(assignedUser.username),
  reviewer: caseInsensitive(reviewerUser.username),
  status: rankSql(findings.status, findingStatusValues),
  updatedAt: findings.updatedAt,
  deletedAt: findings.deletedAt,
};

/**
 * Finding 一覧（全体・ドメイン別・担当・レビュー）の1ページ。
 * 射影・ソート・検索を1箇所にまとめ、一覧ごとに違うのは条件 `where` だけにする。
 */
export async function listFindingItems(
  db: AppEnv["Variables"]["db"],
  query: FindingListQuery,
  where: SQL | undefined,
): Promise<FindingListResponse> {
  const condition = and(
    where,
    matchesAny(query.q, [findings.title, domains.name]),
    matchesAny(query.title, [findings.title]),
    matchesAny(query.domain, [domains.name]),
    query.domainId === undefined ? undefined : eq(findings.domainId, query.domainId),
    riskLevelFilter(findings.notFound, findings.riskLevel, query.riskLevel),
    query.severity && eq(findings.severity, query.severity),
    query.feasibility && eq(findings.feasibility, query.feasibility),
    matchesAny(query.assignee, [assignedUser.username]),
    query.assigneeId === undefined ? undefined : eq(findings.assignedUserId, query.assigneeId),
    matchesAny(query.reviewer, [reviewerUser.username]),
    query.reviewerId === undefined ? undefined : eq(findings.reviewerUserId, query.reviewerId),
    query.status && eq(findings.status, query.status),
  );

  return paginate(
    query,
    ({ limit, offset }) =>
      db
        .select({
          id: findings.id,
          title: findings.title,
          domainId: findings.domainId,
          assignedUserId: findings.assignedUserId,
          reviewerUserId: findings.reviewerUserId,
          status: findings.status,
          notFound: findings.notFound,
          severity: findings.severity,
          feasibility: findings.feasibility,
          riskLevel: findings.riskLevel,
          createdAt: findings.createdAt,
          updatedAt: findings.updatedAt,
          deleted: findings.deleted,
          deletedAt: findings.deletedAt,
          domain: { id: domains.id, name: domains.name, deleted: domains.deleted },
          assignedUser: {
            id: assignedUser.id,
            username: assignedUser.username,
            isAdmin: assignedUser.isAdmin,
          },
          reviewerUser: {
            id: reviewerUser.id,
            username: reviewerUser.username,
            isAdmin: reviewerUser.isAdmin,
          },
          total: totalCount,
        })
        .from(findings)
        .innerJoin(domains, eq(findings.domainId, domains.id))
        .leftJoin(assignedUser, eq(findings.assignedUserId, assignedUser.id))
        .leftJoin(reviewerUser, eq(findings.reviewerUserId, reviewerUser.id))
        .where(condition)
        .orderBy(orderBy(SORT_EXPRESSIONS[query.sort], query.order), desc(findings.id))
        .limit(limit)
        .offset(offset),
    async () => {
      const [row] = await db
        .select({ total: count() })
        .from(findings)
        .innerJoin(domains, eq(findings.domainId, domains.id))
        .leftJoin(assignedUser, eq(findings.assignedUserId, assignedUser.id))
        .leftJoin(reviewerUser, eq(findings.reviewerUserId, reviewerUser.id))
        .where(condition);
      return row?.total ?? 0;
    },
  );
}
