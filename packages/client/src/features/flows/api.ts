import type {
  BulkDeleteResponse,
  BulkRestoreResponse,
  FlowInput,
  FlowListItem,
  FlowResponse,
  UpdateFlowInput,
} from "@riskarm/shared";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch } from "../../shared/api/client";

/** deleted に "include" を渡すと、削除済みの遷移フローも合わせて取得する（管理者だけ） */
export async function fetchFlowsApi(
  domainId: number,
  deleted?: "include",
): Promise<FlowListItem[]> {
  const query = deleted ? `?deleted=${deleted}` : "";
  return apiFetch<FlowListItem[]>(`/api/domains/${domainId}/flows${query}`);
}

export async function fetchFlowApi(id: number): Promise<FlowResponse> {
  return apiFetch<FlowResponse>(`/api/flows/${id}`);
}

export async function createFlowApi(domainId: number, params: FlowInput): Promise<FlowResponse> {
  return apiFetch<FlowResponse>(`/api/domains/${domainId}/flows`, {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function updateFlowApi(id: number, params: UpdateFlowInput): Promise<FlowResponse> {
  return apiFetch<FlowResponse>(`/api/flows/${id}`, {
    method: "PUT",
    body: JSON.stringify(params),
  });
}

export async function deleteFlowApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/flows/${id}`, { method: "DELETE" });
}

export async function restoreFlowApi(id: number): Promise<FlowResponse> {
  return apiFetch<FlowResponse>(`/api/flows/${id}/restore`, { method: "PUT" });
}

export const bulkDeleteFlowsApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/flows/bulk/delete", ids);

export const bulkRestoreFlowsApi = (ids: readonly number[]) =>
  postBulkIds<BulkRestoreResponse>("/api/flows/bulk/restore", ids);
