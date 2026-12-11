import type {
  BulkCreateDomainResponse,
  BulkDeleteResponse,
  BulkRestoreResponse,
  createDomainSchema,
  DomainImportRow,
  DomainListResponse,
  DomainOption,
  DomainResponse,
  updateDomainSchema,
} from "@riskarm/shared";
import type { z } from "zod";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch } from "../../shared/api/client";
import { type ListParams, toListSearch } from "../../shared/hooks/use-list-params";

export type Domain = DomainResponse;
export type { DomainListItem } from "@riskarm/shared";

export type CreateDomainParams = z.input<typeof createDomainSchema>;
/** 省略した項目は今の値を保つ */
export type UpdateDomainParams = z.input<typeof updateDomainSchema>;

export async function fetchDomainsApi(
  params: ListParams,
  filter: { deleted?: "only" } = {},
): Promise<DomainListResponse> {
  return apiFetch<DomainListResponse>(`/api/domains?${toListSearch(params, filter)}`);
}

export async function fetchDomainOptionsApi(): Promise<DomainOption[]> {
  return apiFetch<DomainOption[]>("/api/domains/options");
}

export async function fetchDomainApi(id: number): Promise<Domain> {
  return apiFetch<Domain>(`/api/domains/${id}`);
}

export async function createDomainApi(params: CreateDomainParams): Promise<Domain> {
  return apiFetch<Domain>("/api/domains", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function updateDomainApi(id: number, params: UpdateDomainParams): Promise<Domain> {
  return apiFetch<Domain>(`/api/domains/${id}`, {
    method: "PUT",
    body: JSON.stringify(params),
  });
}

export async function deleteDomainApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/domains/${id}`, {
    method: "DELETE",
  });
}

export async function restoreDomainApi(id: number): Promise<Domain> {
  return apiFetch<Domain>(`/api/domains/${id}/restore`, {
    method: "PUT",
  });
}

export async function bulkCreateDomainsApi(
  domains: DomainImportRow[],
): Promise<BulkCreateDomainResponse> {
  return apiFetch<BulkCreateDomainResponse>("/api/domains/bulk", {
    method: "POST",
    body: JSON.stringify({ domains }),
  });
}

export const bulkDeleteDomainsApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/domains/bulk/delete", ids);

export const bulkRestoreDomainsApi = (ids: readonly number[]) =>
  postBulkIds<BulkRestoreResponse>("/api/domains/bulk/restore", ids);
