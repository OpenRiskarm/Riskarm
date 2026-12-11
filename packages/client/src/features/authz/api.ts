import type {
  AuthzCellKey,
  AuthzCellResponse,
  AuthzMatrixPageResponse,
  DomainRoleResponse,
  upsertCellSchema,
} from "@riskarm/shared";
import type { z } from "zod";
import { apiFetch } from "../../shared/api/client";

export type AuthzRole = AuthzMatrixPageResponse["roles"][number];
export type AuthzCell = AuthzMatrixPageResponse["cells"][number];
export type AuthzLinkedFinding = AuthzMatrixPageResponse["findings"][number];

type UpsertCellInput = z.input<typeof upsertCellSchema>;

/** 1回の更新で変える値。省略した値はサーバーが現在値を保つ */
export type AuthzCellPatch = Omit<UpsertCellInput, keyof AuthzCellKey>;

export type { AuthzCellKey };

export async function fetchAuthzMatrixApi(domainId: number): Promise<AuthzMatrixPageResponse> {
  return apiFetch<AuthzMatrixPageResponse>(`/api/domains/${domainId}/authz`);
}

/** 有効なロール。発生箇所のロールの選択肢に使う */
export async function fetchRolesApi(domainId: number): Promise<AuthzRole[]> {
  return apiFetch<AuthzRole[]>(`/api/domains/${domainId}/authz/roles`);
}

export async function upsertAuthzCellApi(
  key: AuthzCellKey,
  patch: AuthzCellPatch,
): Promise<AuthzCellResponse> {
  return apiFetch<AuthzCellResponse>("/api/authz/cells", {
    method: "PUT",
    body: JSON.stringify({ ...key, ...patch }),
  });
}

export async function splitEndpointApi(
  endpointId: number,
  split: boolean,
): Promise<{ endpointId: number; split: boolean }> {
  return apiFetch(`/api/authz/endpoints/${endpointId}/split`, {
    method: "PUT",
    body: JSON.stringify({ split }),
  });
}

export async function fetchDeletedRolesApi(domainId: number): Promise<DomainRoleResponse[]> {
  return apiFetch<DomainRoleResponse[]>(`/api/domains/${domainId}/authz/roles?deleted=only`);
}

export async function createRoleApi(domainId: number, name: string): Promise<DomainRoleResponse> {
  return apiFetch<DomainRoleResponse>(`/api/domains/${domainId}/authz/roles`, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function renameRoleApi(id: number, name: string): Promise<DomainRoleResponse> {
  return apiFetch<DomainRoleResponse>(`/api/authz/roles/${id}`, {
    method: "PUT",
    body: JSON.stringify({ name }),
  });
}

export async function reorderRolesApi(domainId: number, roleIds: number[]): Promise<AuthzRole[]> {
  return apiFetch<AuthzRole[]>(`/api/domains/${domainId}/authz/roles/order`, {
    method: "PUT",
    body: JSON.stringify({ roleIds }),
  });
}

export async function deleteRoleApi(id: number): Promise<DomainRoleResponse> {
  return apiFetch<DomainRoleResponse>(`/api/authz/roles/${id}`, { method: "DELETE" });
}

export async function restoreRoleApi(id: number): Promise<DomainRoleResponse> {
  return apiFetch<DomainRoleResponse>(`/api/authz/roles/${id}/restore`, { method: "PUT" });
}
