import type {
  AttributeInput,
  AttributeResponse,
  AttributeUsage,
  BulkDeleteResponse,
} from "@riskarm/shared";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch } from "../../shared/api/client";

export async function fetchAttributesApi(): Promise<AttributeResponse[]> {
  return apiFetch<AttributeResponse[]>("/api/attributes");
}

export async function fetchAttributeUsageApi(): Promise<AttributeUsage> {
  return apiFetch<AttributeUsage>("/api/attributes/usage");
}

export async function createAttributeApi(input: AttributeInput): Promise<AttributeResponse> {
  return apiFetch<AttributeResponse>("/api/attributes", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateAttributeApi(
  id: number,
  input: AttributeInput,
): Promise<AttributeResponse> {
  return apiFetch<AttributeResponse>(`/api/attributes/${id}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function deleteAttributeApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch(`/api/attributes/${id}`, { method: "DELETE" });
}

export const bulkDeleteAttributesApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/attributes/bulk/delete", ids);
