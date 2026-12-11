import type {
  assignFindingSchema,
  assignReviewerSchema,
  BulkAssignFindingsInput,
  BulkAssignReviewerInput,
  createFindingSchema,
  FindingBulkAssignResponse,
  FindingBulkDeleteResponse,
  FindingBulkRestoreResponse,
  FindingListResponse,
  FindingResponse,
  progressFindingSchema,
  updateFindingSchema,
} from "@riskarm/shared";
import type { z } from "zod";
import { apiFetch } from "../../shared/api/client";
import type { FindingFilter, UserFindingRole } from "../../shared/api/list-filters";
import { type ListParams, toListSearch } from "../../shared/hooks/use-list-params";

export type { FindingListItem, FindingLocation } from "@riskarm/shared";
export type Finding = FindingResponse;

export type CreateFindingParams = z.input<typeof createFindingSchema>;
/** 省略した項目は今の値を保つ */
export type UpdateFindingParams = z.input<typeof updateFindingSchema>;

export async function fetchFindingsApi(
  params: ListParams,
  filter: FindingFilter = {},
): Promise<FindingListResponse> {
  return apiFetch<FindingListResponse>(`/api/findings?${toListSearch(params, { ...filter })}`);
}

/**
 * ドメイン詳細の一覧。全体一覧の domainId の条件とは規則が異なり、
 * 削除済みドメインは非管理者には 404、管理者には配下を返す。
 */
export async function fetchDomainFindingsApi(
  domainId: number,
  params: ListParams,
): Promise<FindingListResponse> {
  return apiFetch<FindingListResponse>(`/api/domains/${domainId}/findings?${toListSearch(params)}`);
}

export async function fetchFindingApi(id: number): Promise<Finding> {
  return apiFetch<Finding>(`/api/findings/${id}`);
}

export async function createFindingApi(
  domainId: number,
  data: CreateFindingParams,
): Promise<Finding> {
  return apiFetch<Finding>(`/api/domains/${domainId}/findings`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateFindingApi(id: number, data: UpdateFindingParams): Promise<Finding> {
  return apiFetch<Finding>(`/api/findings/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export type ProgressFindingParams = z.input<typeof progressFindingSchema>;
export type AssignFindingParams = z.input<typeof assignFindingSchema>;
export type AssignReviewerParams = z.input<typeof assignReviewerSchema>;

export async function progressFindingApi(
  id: number,
  data: ProgressFindingParams,
): Promise<Finding> {
  return apiFetch<Finding>(`/api/findings/${id}/progress`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function assignFindingApi(id: number, data: AssignFindingParams): Promise<Finding> {
  return apiFetch<Finding>(`/api/findings/${id}/assign`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function assignReviewerApi(id: number, data: AssignReviewerParams): Promise<Finding> {
  return apiFetch<Finding>(`/api/findings/${id}/assign-reviewer`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deleteFindingApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/findings/${id}`, {
    method: "DELETE",
  });
}

export async function restoreFindingApi(id: number): Promise<Finding> {
  return apiFetch<Finding>(`/api/findings/${id}/restore`, {
    method: "PUT",
  });
}

export type { BulkAssignFindingsInput, BulkAssignReviewerInput, FindingBulkAssignResponse };

/** 削除されていない Finding をまとめて削除する（管理者のみ） */
export async function bulkDeleteFindingsApi(
  findingIds: readonly number[],
): Promise<FindingBulkDeleteResponse> {
  return apiFetch<FindingBulkDeleteResponse>("/api/findings/bulk/delete", {
    method: "POST",
    body: JSON.stringify({ findingIds }),
  });
}

/** 削除済みの Finding をまとめて復元する（管理者のみ） */
export async function bulkRestoreFindingsApi(
  findingIds: readonly number[],
): Promise<FindingBulkRestoreResponse> {
  return apiFetch<FindingBulkRestoreResponse>("/api/findings/bulk/restore", {
    method: "POST",
    body: JSON.stringify({ findingIds }),
  });
}

/** 担当者をまとめて変える（管理者のみ）。変えた行と変更前の担当者を返す */
export async function bulkAssignFindingsApi(
  params: BulkAssignFindingsInput,
): Promise<FindingBulkAssignResponse> {
  return apiFetch<FindingBulkAssignResponse>("/api/findings/bulk/assign", {
    method: "PUT",
    body: JSON.stringify(params),
  });
}

/** レビュアーをまとめて変える。管理者以外は自分が担当者の行だけが変わる */
export async function bulkAssignReviewerApi(
  params: BulkAssignReviewerInput,
): Promise<FindingBulkAssignResponse> {
  return apiFetch<FindingBulkAssignResponse>("/api/findings/bulk/assign-reviewer", {
    method: "PUT",
    body: JSON.stringify(params),
  });
}

/** ユーザーが担当（findings）またはレビュー（reviews）する Finding の一覧 */
export async function fetchUserFindingsApi(
  userId: number,
  role: UserFindingRole,
  params: ListParams,
): Promise<FindingListResponse> {
  return apiFetch<FindingListResponse>(`/api/users/${userId}/${role}?${toListSearch(params)}`);
}
