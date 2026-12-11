import type { FindingRevisionSnapshot } from "@riskarm/shared";
import type { AppEnv } from "../../app";
import { domainRoles, endpoints, users } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import type { StoredFinding } from "../revisions/fields";
import { revisionHandlers } from "../revisions/handlers";
import { loadFlowsByIds } from "./flow-links";
import { toFindingLocations } from "./locations";
import { FINDING_NOT_FOUND, loadFindingDetail } from "./query";
import { loadTestItemsByIds } from "./test-item-links";

type Db = AppEnv["Variables"]["db"];

/** 主キーで引く。空なら読まない */
function selectByIds<T>(ids: readonly number[], query: (ids: readonly number[]) => Promise<T[]>) {
  const unique = [...new Set(ids)];
  return unique.length === 0 ? Promise.resolve([]) : query(unique);
}

/**
 * バージョンの紐づけとユーザーを、詳細の応答と同じ表示用の形にする。参照先は削除済みも含めて引く。
 * 物理削除されたユーザーは null（id は残す）
 */
async function toFindingRevisionSnapshot(
  db: Db,
  { locations, testItemIds, flowIds, ...stored }: StoredFinding,
  domainUrl: string,
): Promise<FindingRevisionSnapshot> {
  const [endpointRows, roleRows, testItems, flows, userRows] = await Promise.all([
    selectByIds(
      locations.map((location) => location.endpointId),
      (ids) =>
        db
          .select({
            id: endpoints.id,
            method: endpoints.method,
            origin: endpoints.origin,
            path: endpoints.path,
          })
          .from(endpoints)
          .where(inJsonArray(endpoints.id, ids)),
    ),
    selectByIds(
      locations.flatMap(({ roleId }) => (roleId === null ? [] : [roleId])),
      (ids) =>
        db
          .select({ id: domainRoles.id, name: domainRoles.name })
          .from(domainRoles)
          .where(inJsonArray(domainRoles.id, ids)),
    ),
    loadTestItemsByIds(db, testItemIds),
    loadFlowsByIds(db, flowIds),
    selectByIds(
      [stored.assignedUserId, stored.reviewerUserId].flatMap((id) => (id === null ? [] : [id])),
      (ids) =>
        db
          .select({ id: users.id, username: users.username })
          .from(users)
          .where(inJsonArray(users.id, ids)),
    ),
  ]);
  const userById = new Map(userRows.map((user) => [user.id, user]));
  const userOf = (id: number | null) => (id === null ? null : (userById.get(id) ?? null));
  return {
    ...stored,
    locations: toFindingLocations(
      locations,
      {
        endpoints: new Map(endpointRows.map((endpoint) => [endpoint.id, endpoint])),
        roles: new Map(roleRows.map((role) => [role.id, role])),
      },
      domainUrl,
    ),
    testItems,
    flows,
    assignedUser: userOf(stored.assignedUserId),
    reviewerUser: userOf(stored.reviewerUserId),
  };
}

export const {
  listRevisionsHandler: listFindingRevisionsHandler,
  getRevisionHandler: getFindingRevisionHandler,
} = revisionHandlers({
  entity: "finding",
  notFound: FINDING_NOT_FOUND,
  find: async (db, id, user) => {
    const detail = await loadFindingDetail(db, id, user);
    return (
      detail && {
        version: detail.finding.version,
        createdAt: detail.finding.createdAt,
        domainUrl: detail.domain.url,
      }
    );
  },
  toSnapshot: (db, stored, { domainUrl }) => toFindingRevisionSnapshot(db, stored, domainUrl),
});
