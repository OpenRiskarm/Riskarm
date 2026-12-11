import type { AssigneeFilter, PerspectiveTarget, TestProgress, TestResult } from "@riskarm/shared";

// 一覧の条件。query-keys のキーにも入れるので feature の外に置く

/** Finding の全体一覧の条件。表の列の検索の条件（ドメインなど）は ListParams の filters で送る */
export interface FindingFilter {
  deleted?: "only";
}

/** 診断観点の一覧の条件。表の列の検索の条件（分類など）は ListParams の filters で送る */
export interface PerspectiveFilters {
  deleted?: "only";
}

/** ドメインの診断項目一覧の条件。assigneeUserId の "none" は未割当 */
export interface TestItemFilters {
  progress?: TestProgress;
  result?: TestResult;
  /** 担当者名の部分一致 */
  assignee?: string;
  assigneeUserId?: AssigneeFilter;
  endpointId?: number;
  flowId?: number;
  /** 対象の種類。ENDPOINT はエンドポイントの項目だけ、FLOW は遷移フローの項目だけ */
  target?: PerspectiveTarget;
  perspectiveId?: number;
}

/** ユーザーの担当（findings）またはレビュー（reviews）の Finding 一覧 */
export type UserFindingRole = "findings" | "reviews";
