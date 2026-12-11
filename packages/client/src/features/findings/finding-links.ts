import {
  type AuthzCellKey,
  type AuthzTarget,
  authzCellKey,
  type FindingTestItem,
  findingLocationKey,
  findingTestItemNotFoundSchema,
  PerspectiveTarget,
  type TestItemResponse,
} from "@riskarm/shared";
import { ApiError } from "../../shared/api/client";

/**
 * Finding と診断項目・認可のセル・遷移フローの紐づけ。
 * - 診断項目：Finding に直接紐づける。紐づけた診断項目のエンドポイントは、ロールの無い発生箇所にし、
 *   遷移フローの項目なら、その遷移フローを紐づける
 * - 認可のセル：発生箇所にエンドポイント・ロール・対象の組がある。診断項目には影響しない
 */
export interface LinkLocation {
  endpointId: number;
  parameter: string;
  roleId: number | null;
  /** ロールが無い発生箇所では使わない */
  target: AuthzTarget;
}

export interface FindingLinks {
  testItems: FindingTestItem[];
  locations: LinkLocation[];
  flowIds: number[];
}

/** 診断項目の一覧の行か詳細を、紐づけの形にする */
export const toLinkedTestItem = (
  item: Pick<TestItemResponse, "id" | "perspectiveId" | "deleted" | "endpointId" | "flowId"> & {
    perspective: { title: string };
    endpoint: { method: string; path: string } | null;
    flow: { name: string } | null;
  },
): FindingTestItem => {
  const common = {
    id: item.id,
    perspective: { id: item.perspectiveId, title: item.perspective.title },
    deleted: item.deleted,
  };
  if (item.endpointId !== null && item.endpoint) {
    return {
      ...common,
      target: PerspectiveTarget.ENDPOINT,
      endpointId: item.endpointId,
      method: item.endpoint.method,
      path: item.endpoint.path,
    };
  }
  if (item.flowId !== null && item.flow) {
    return {
      ...common,
      target: PerspectiveTarget.FLOW,
      flowId: item.flowId,
      flowName: item.flow.name,
    };
  }
  throw new Error(`診断項目 ${item.id} の対象（エンドポイント・遷移フロー）がありません`);
};

const endpointIdOf = (item: FindingTestItem) =>
  item.target === PerspectiveTarget.ENDPOINT ? item.endpointId : undefined;
const flowIdOf = (item: FindingTestItem) =>
  item.target === PerspectiveTarget.FLOW ? item.flowId : undefined;
const definedIds = (ids: (number | undefined)[]) =>
  ids.filter((id): id is number => id !== undefined);

/** ロール付きの発生箇所が指すセル。同じセルは1つにまとめる */
export function linkedAuthzCells(locations: readonly LinkLocation[]): AuthzCellKey[] {
  const cells = new Map<string, AuthzCellKey>();
  for (const { endpointId, roleId, target } of locations) {
    if (roleId === null) continue;
    const cell = { endpointId, roleId, target };
    cells.set(authzCellKey(cell), cell);
  }
  return [...cells.values()];
}

/**
 * 診断項目の表で選択を変えた結果。
 * 新しく選んだ項目のエンドポイントにロールの無い発生箇所が無ければ、パラメータが空の発生箇所を加え、
 * 遷移フローの項目なら、その遷移フローを加える
 * （サーバーと同じく、開いた時点で紐づいていた項目は選び直しても加えない）。
 * 外した項目のエンドポイントと遷移フローは、ほかに選んでいる項目が無ければ、この選択で加えたものを外す。
 * ダイアログを開いた時点にあった発生箇所と遷移フロー（手で入力したもの、前に紐づけたときに加わったもの）は外さない
 *
 * @param initial ダイアログを開いた時点の紐づけ
 */
export function selectTestItems(
  links: FindingLinks,
  checked: readonly FindingTestItem[],
  unchecked: readonly FindingTestItem[],
  initial: FindingLinks,
): FindingLinks {
  const uncheckedIds = new Set(unchecked.map((item) => item.id));
  const linkedIds = new Set(links.testItems.map((item) => item.id));
  const testItems = [
    ...links.testItems.filter((item) => !uncheckedIds.has(item.id)),
    ...checked.filter((item) => !linkedIds.has(item.id)),
  ];
  const initialIds = new Set(initial.testItems.map((item) => item.id));
  const newlyChecked = checked.filter((item) => !initialIds.has(item.id));
  /** 外した項目の ID のうち、ほかに選んでいる項目が無いもの */
  const released = (idOf: (item: FindingTestItem) => number | undefined) => {
    const stillLinked = new Set(definedIds(testItems.map(idOf)));
    return new Set(definedIds(unchecked.map(idOf)).filter((id) => !stillLinked.has(id)));
  };

  const releasedEndpoints = released(endpointIdOf);
  const initialKeys = new Set(initial.locations.map(findingLocationKey));
  let locations = links.locations.filter(
    (l) =>
      !(
        releasedEndpoints.has(l.endpointId) &&
        l.roleId === null &&
        l.parameter === "" &&
        !initialKeys.has(findingLocationKey(l))
      ),
  );
  for (const endpointId of definedIds(newlyChecked.map(endpointIdOf))) {
    if (locations.some((l) => l.endpointId === endpointId && l.roleId === null)) continue;
    locations = [...locations, { endpointId, parameter: "", roleId: null, target: "OWN" }];
  }

  const releasedFlows = released(flowIdOf);
  const initialFlowIds = new Set(initial.flowIds);
  const flowIds = links.flowIds.filter((id) => !releasedFlows.has(id) || initialFlowIds.has(id));
  for (const flowId of definedIds(newlyChecked.map(flowIdOf))) {
    if (!flowIds.includes(flowId)) flowIds.push(flowId);
  }
  return { testItems, locations, flowIds };
}

/** 認可のセルの選択を切り替える。外すときはそのセルの発生箇所（パラメータ違いも）をすべて外す */
export function toggleAuthzCell(links: FindingLinks, cell: AuthzCellKey): FindingLinks {
  const inCell = (l: LinkLocation) =>
    l.endpointId === cell.endpointId && l.roleId === cell.roleId && l.target === cell.target;
  return {
    ...links,
    locations: links.locations.some(inCell)
      ? links.locations.filter((l) => !inCell(l))
      : [...links.locations, { ...cell, parameter: "" }],
  };
}

export interface LinkChanges {
  addedLocations: number;
  removedLocations: number;
  addedCells: number;
  removedCells: number;
  addedTests: number;
  removedTests: number;
  addedFlows: number;
  removedFlows: number;
}

const countMissing = <T>(items: readonly T[], others: readonly T[], key: (item: T) => string) => {
  const keys = new Set(others.map(key));
  return new Set(items.map(key).filter((k) => !keys.has(k))).size;
};

/** 紐づけの変更で増減する発生箇所・認可のセル・診断項目・遷移フローの件数 */
export function summarizeLinkChanges(before: FindingLinks, after: FindingLinks): LinkChanges {
  const beforeCells = linkedAuthzCells(before.locations);
  const afterCells = linkedAuthzCells(after.locations);
  const testKey = (item: FindingTestItem) => String(item.id);
  return {
    addedLocations: countMissing(after.locations, before.locations, findingLocationKey),
    removedLocations: countMissing(before.locations, after.locations, findingLocationKey),
    addedCells: countMissing(afterCells, beforeCells, authzCellKey),
    removedCells: countMissing(beforeCells, afterCells, authzCellKey),
    addedTests: countMissing(after.testItems, before.testItems, testKey),
    removedTests: countMissing(before.testItems, after.testItems, testKey),
    addedFlows: countMissing(after.flowIds, before.flowIds, String),
    removedFlows: countMissing(before.flowIds, after.flowIds, String),
  };
}

/** 紐づけられない診断項目で保存が拒まれたとき、画面を離れた後なら出す通知 */
export const REJECTED_AFTER_LEAVING =
  "削除された診断項目が紐づいているため保存されていません。入力は下書きに残っています";

/** 保存の 400 で、紐づけられないと返された診断項目の ID。ほかのエラーは undefined */
export function rejectedTestItemIds(error: unknown): number[] | undefined {
  if (!(error instanceof ApiError && error.status === 400)) return undefined;
  return findingTestItemNotFoundSchema.safeParse(error.data).data?.testItemIds;
}
