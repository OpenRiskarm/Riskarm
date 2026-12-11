import type {
  ApiTokenResponse,
  CreateApiTokenInput,
  CreateApiTokenResponse,
} from "@riskarm/shared";
import { apiFetch } from "../../shared/api/client";

/** トークンの所有者。self は自分、数値は管理者が扱う他のユーザーの ID */
export type ApiTokenOwner = "self" | number;

const tokensPath = (owner: ApiTokenOwner) =>
  owner === "self" ? "/api/api-tokens" : `/api/users/${owner}/api-tokens`;

export async function fetchApiTokensApi(owner: ApiTokenOwner): Promise<ApiTokenResponse[]> {
  return apiFetch<ApiTokenResponse[]>(tokensPath(owner));
}

export async function createApiTokenApi(
  owner: ApiTokenOwner,
  data: CreateApiTokenInput,
): Promise<CreateApiTokenResponse> {
  return apiFetch<CreateApiTokenResponse>(tokensPath(owner), {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function deleteApiTokenApi(
  owner: ApiTokenOwner,
  id: number,
): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`${tokensPath(owner)}/${id}`, {
    method: "DELETE",
  });
}
