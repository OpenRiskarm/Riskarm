import type {
  changePasswordSchema,
  createUserSchema,
  SelectOption,
  UpdateUserRoleInput,
  UserListResponse,
  UserResponse,
} from "@riskarm/shared";
import type { z } from "zod";
import { apiFetch } from "../../shared/api/client";
import { type ListParams, toListSearch } from "../../shared/hooks/use-list-params";

export type User = UserResponse;
export type CreateUserParams = z.input<typeof createUserSchema>;

/** ユーザー管理の一覧（管理者のみ） */
export async function fetchUsersApi(params: ListParams): Promise<UserListResponse> {
  return apiFetch<UserListResponse>(`/api/users?${toListSearch(params)}`);
}

/** 担当者・レビュアーの選択肢 */
export async function fetchUserOptionsApi(): Promise<SelectOption[]> {
  return apiFetch<SelectOption[]>("/api/users/options");
}

export async function fetchUserApi(id: number): Promise<User> {
  return apiFetch<User>(`/api/users/${id}`);
}

export async function createUserApi(data: CreateUserParams): Promise<User> {
  return apiFetch<User>("/api/users", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function deleteUserApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/users/${id}`, {
    method: "DELETE",
  });
}

export async function updateUserRoleApi(id: number, data: UpdateUserRoleInput): Promise<User> {
  return apiFetch<User>(`/api/users/${id}/role`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export type ChangePasswordParams = z.input<typeof changePasswordSchema>;

export async function changePasswordApi(
  id: number,
  data: ChangePasswordParams,
): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/users/${id}/password`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}
