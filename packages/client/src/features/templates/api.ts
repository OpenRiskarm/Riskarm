import type {
  BulkDeleteResponse,
  BulkRestoreResponse,
  createTemplateSchema,
  TemplateListResponse,
  TemplateOption,
  TemplateResponse,
  updateTemplateSchema,
} from "@riskarm/shared";
import type { z } from "zod";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch } from "../../shared/api/client";
import { type ListParams, toListSearch } from "../../shared/hooks/use-list-params";

export type Template = TemplateResponse;

export type CreateTemplateParams = z.input<typeof createTemplateSchema>;
/** 省略した項目は今の値を保つ */
export type UpdateTemplateParams = z.input<typeof updateTemplateSchema>;

export async function fetchTemplatesApi(
  params: ListParams,
  filter: { deleted?: "only" } = {},
): Promise<TemplateListResponse> {
  return apiFetch<TemplateListResponse>(`/api/templates?${toListSearch(params, filter)}`);
}

/** Finding フォームの「テンプレートから挿入」と診断観点の既定のテンプレートの選択肢 */
export async function fetchTemplateOptionsApi(): Promise<TemplateOption[]> {
  return apiFetch<TemplateOption[]>("/api/templates/options");
}

/** deleted が "only" なら削除済みのテンプレートの分類（管理者のみ） */
export async function fetchTemplateCategoriesApi(deleted?: "only"): Promise<string[]> {
  return apiFetch<string[]>(`/api/templates/categories${deleted ? "?deleted=only" : ""}`);
}

export async function fetchTemplateApi(id: number): Promise<Template> {
  return apiFetch<Template>(`/api/templates/${id}`);
}

export async function createTemplateApi(params: CreateTemplateParams): Promise<Template> {
  return apiFetch<Template>("/api/templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function updateTemplateApi(
  id: number,
  params: UpdateTemplateParams,
): Promise<Template> {
  return apiFetch<Template>(`/api/templates/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function deleteTemplateApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch(`/api/templates/${id}`, { method: "DELETE" });
}

export async function restoreTemplateApi(id: number): Promise<Template> {
  return apiFetch<Template>(`/api/templates/${id}/restore`, { method: "PUT" });
}

export const bulkDeleteTemplatesApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/templates/bulk/delete", ids);

export const bulkRestoreTemplatesApi = (ids: readonly number[]) =>
  postBulkIds<BulkRestoreResponse>("/api/templates/bulk/restore", ids);
