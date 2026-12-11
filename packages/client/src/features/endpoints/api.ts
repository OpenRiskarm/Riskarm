import type {
  BulkDeleteResponse,
  BulkRestoreResponse,
  EndpointCreateResponse,
  EndpointDetailResponse,
  EndpointImportItem,
  EndpointImportResponse,
  EndpointInput,
  EndpointListResponse,
  EndpointOption,
  EndpointUpdateResponse,
  updateEndpointSchema,
} from "@riskarm/shared";
import type { z } from "zod";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch } from "../../shared/api/client";
import { type ListParams, toListSearch } from "../../shared/hooks/use-list-params";

export type UpdateEndpointParams = z.input<typeof updateEndpointSchema>;

export async function fetchEndpointsApi(
  domainId: number,
  params: ListParams,
  filter: { deleted?: "include" } = {},
): Promise<EndpointListResponse> {
  return apiFetch<EndpointListResponse>(
    `/api/domains/${domainId}/endpoints?${toListSearch(params, filter)}`,
  );
}

export async function fetchEndpointOptionsApi(domainId: number): Promise<EndpointOption[]> {
  return apiFetch<EndpointOption[]>(`/api/domains/${domainId}/endpoints/options`);
}

export async function fetchEndpointApi(id: number): Promise<EndpointDetailResponse> {
  return apiFetch<EndpointDetailResponse>(`/api/endpoints/${id}`);
}

export async function createEndpointApi(
  domainId: number,
  params: EndpointInput,
): Promise<EndpointCreateResponse> {
  return apiFetch<EndpointCreateResponse>(`/api/domains/${domainId}/endpoints`, {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function importEndpointsApi(
  domainId: number,
  endpoints: EndpointImportItem[],
): Promise<EndpointImportResponse> {
  return apiFetch<EndpointImportResponse>(`/api/domains/${domainId}/endpoints/import`, {
    method: "POST",
    body: JSON.stringify({ endpoints }),
  });
}

export async function updateEndpointApi(
  id: number,
  params: UpdateEndpointParams,
): Promise<EndpointUpdateResponse> {
  return apiFetch<EndpointUpdateResponse>(`/api/endpoints/${id}`, {
    method: "PUT",
    body: JSON.stringify(params),
  });
}

export async function deleteEndpointApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/endpoints/${id}`, { method: "DELETE" });
}

export async function restoreEndpointApi(id: number): Promise<EndpointDetailResponse> {
  return apiFetch<EndpointDetailResponse>(`/api/endpoints/${id}/restore`, { method: "PUT" });
}

export const bulkDeleteEndpointsApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/endpoints/bulk/delete", ids);

export const bulkRestoreEndpointsApi = (ids: readonly number[]) =>
  postBulkIds<BulkRestoreResponse>("/api/endpoints/bulk/restore", ids);
