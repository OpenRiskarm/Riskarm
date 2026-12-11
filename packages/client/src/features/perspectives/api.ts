import type {
  BulkDeleteResponse,
  BulkRestoreResponse,
  createPerspectiveSchema,
  PerspectiveImportResponse,
  PerspectiveListResponse,
  PerspectiveOption,
  PerspectiveResponse,
  PerspectiveSortKey,
  PerspectiveTransfer,
  updatePerspectiveSchema,
} from "@riskarm/shared";
import type { z } from "zod";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch, apiFetchBlob } from "../../shared/api/client";
import type { PerspectiveFilters } from "../../shared/api/list-filters";
import { type ListParams, toListSearch } from "../../shared/hooks/use-list-params";

export type Perspective = PerspectiveResponse;

/** フォームが送る全項目。domainId は作成だけで使う（null はグローバル、値はそのドメイン固有） */
export type PerspectiveParams = z.input<typeof createPerspectiveSchema>;
/** 省略した項目は今の値を保つ */
export type UpdatePerspectiveParams = z.input<typeof updatePerspectiveSchema>;

export async function fetchPerspectivesApi(
  params: ListParams<PerspectiveSortKey>,
  filters: PerspectiveFilters = {},
): Promise<PerspectiveListResponse> {
  return apiFetch<PerspectiveListResponse>(
    `/api/perspectives?${toListSearch(params, { ...filters })}`,
  );
}

/** domainId を省略するとグローバルの診断観点だけ。指定するとそのドメイン固有のものも含める */
export async function fetchPerspectiveOptionsApi(domainId?: number): Promise<PerspectiveOption[]> {
  return apiFetch<PerspectiveOption[]>(
    `/api/perspectives/options${domainId === undefined ? "" : `?domainId=${domainId}`}`,
  );
}

export async function fetchPerspectiveApi(id: number): Promise<Perspective> {
  return apiFetch<Perspective>(`/api/perspectives/${id}`);
}

export async function createPerspectiveApi(params: PerspectiveParams): Promise<Perspective> {
  return apiFetch<Perspective>("/api/perspectives", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function updatePerspectiveApi(
  id: number,
  params: UpdatePerspectiveParams,
): Promise<Perspective> {
  return apiFetch<Perspective>(`/api/perspectives/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function deletePerspectiveApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch(`/api/perspectives/${id}`, { method: "DELETE" });
}

export async function restorePerspectiveApi(id: number): Promise<Perspective> {
  return apiFetch<Perspective>(`/api/perspectives/${id}/restore`, { method: "PUT" });
}

/** テンプレートとグローバルの診断観点の JSON ファイル。管理者だけが使える */
export async function exportPerspectivesApi(): Promise<Blob> {
  return apiFetchBlob("/api/perspectives/export");
}

export async function importPerspectivesApi(
  file: PerspectiveTransfer,
): Promise<PerspectiveImportResponse> {
  return apiFetch<PerspectiveImportResponse>("/api/perspectives/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(file),
  });
}

export const bulkDeletePerspectivesApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/perspectives/bulk/delete", ids);

export const bulkRestorePerspectivesApi = (ids: readonly number[]) =>
  postBulkIds<BulkRestoreResponse>("/api/perspectives/bulk/restore", ids);
