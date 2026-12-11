import type { BulkDeleteResponse, CredentialInput, CredentialResponse } from "@riskarm/shared";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch } from "../../shared/api/client";

export async function fetchCredentialsApi(domainId: number): Promise<CredentialResponse[]> {
  return apiFetch<CredentialResponse[]>(`/api/domains/${domainId}/credentials`);
}

export async function createCredentialApi(
  domainId: number,
  params: CredentialInput,
): Promise<CredentialResponse> {
  return apiFetch<CredentialResponse>(`/api/domains/${domainId}/credentials`, {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function updateCredentialApi(
  id: number,
  params: CredentialInput,
): Promise<CredentialResponse> {
  return apiFetch<CredentialResponse>(`/api/credentials/${id}`, {
    method: "PUT",
    body: JSON.stringify(params),
  });
}

export async function deleteCredentialApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/credentials/${id}`, {
    method: "DELETE",
  });
}

export const bulkDeleteCredentialsApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/credentials/bulk/delete", ids);
