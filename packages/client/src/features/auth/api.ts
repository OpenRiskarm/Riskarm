import type { AuthUser } from "@riskarm/shared";
import { apiFetch, removeToken, setToken } from "../../shared/api/client";

export type User = AuthUser;

export interface LoginResponse {
  token: string;
  user: User;
}

export interface CheckAuthResponse {
  user: User;
}

export async function loginApi(credentials: {
  username: string;
  password: string;
}): Promise<LoginResponse> {
  const data = await apiFetch<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(credentials),
    anonymous: true,
  });
  setToken(data.token);
  return data;
}

export async function logoutApi(): Promise<void> {
  try {
    await apiFetch<void>("/api/auth/logout", { method: "POST" });
  } finally {
    removeToken();
  }
}

export async function checkAuthApi(): Promise<CheckAuthResponse> {
  return { user: await apiFetch<User>("/api/auth/check") };
}
