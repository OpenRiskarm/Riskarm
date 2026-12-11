import type {
  bulkUpdateTestItemsSchema,
  expandTestItemsSchema,
  TestItemBulkUpdateResponse,
  TestItemDetailResponse,
  TestItemExpandResponse,
  TestItemListResponse,
  TestItemResponse,
  TestMatrixResponse,
} from "@riskarm/shared";
import type { z } from "zod";
import { apiFetch } from "../../shared/api/client";
import type { TestItemFilters } from "../../shared/api/list-filters";
import { type ListParams, toListSearch } from "../../shared/hooks/use-list-params";

/** マトリクスのセルに持つ、後勝ちで更新する値 */
export type TestItemFields = Pick<TestItemResponse, "progress" | "result" | "assigneeUserId">;

/** 1回の更新。メモは version が一致したときだけ保存される */
export type TestItemPatch = Partial<TestItemFields> | { note: string; version: number };

export async function fetchTestMatrixApi(domainId: number): Promise<TestMatrixResponse> {
  return apiFetch<TestMatrixResponse>(`/api/domains/${domainId}/test-items/matrix`);
}

export async function fetchTestItemApi(id: number): Promise<TestItemDetailResponse> {
  return apiFetch<TestItemDetailResponse>(`/api/test-items/${id}`);
}

export async function updateTestItemApi(
  id: number,
  params: TestItemPatch,
): Promise<TestItemResponse> {
  return apiFetch<TestItemResponse>(`/api/test-items/${id}`, {
    method: "PATCH",
    body: JSON.stringify(params),
  });
}

export async function fetchUserTestItemsApi(
  userId: number,
  params: ListParams,
): Promise<TestItemListResponse> {
  return apiFetch<TestItemListResponse>(`/api/users/${userId}/test-items?${toListSearch(params)}`);
}

export async function fetchDomainTestItemsApi(
  domainId: number,
  params: ListParams,
  filters: TestItemFilters,
): Promise<TestItemListResponse> {
  const search = toListSearch(params, { ...filters });
  return apiFetch<TestItemListResponse>(`/api/domains/${domainId}/test-items?${search}`);
}

export async function expandTestItemsApi(
  domainId: number,
  params: z.input<typeof expandTestItemsSchema>,
): Promise<TestItemExpandResponse> {
  return apiFetch<TestItemExpandResponse>(`/api/domains/${domainId}/test-items/expand`, {
    method: "POST",
    body: JSON.stringify(params),
  });
}

/** 省略した項目は変えない */
export type TestItemBulkUpdateParams = z.input<typeof bulkUpdateTestItemsSchema>;

export async function bulkUpdateTestItemsApi(
  domainId: number,
  params: TestItemBulkUpdateParams,
): Promise<TestItemBulkUpdateResponse> {
  return apiFetch<TestItemBulkUpdateResponse>(`/api/domains/${domainId}/test-items/bulk`, {
    method: "PUT",
    body: JSON.stringify(params),
  });
}
