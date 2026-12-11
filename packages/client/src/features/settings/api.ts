import type {
  SettingsResponse as Setting,
  UpdateSettingsInput as UpdateSettingsParams,
} from "@riskarm/shared";
import { apiFetch } from "../../shared/api/client";

export type { Setting, UpdateSettingsParams };

/** サーバーが公開するチャネル種別と入力欄の定義。画面側に種別ごとのコードを持たない。 */
export interface ChannelTypeInfo {
  type: string;
  label: string;
  fields: {
    name: string;
    label: string;
    type: "text" | "url" | "password";
    placeholder?: string;
    help?: string;
  }[];
}

export interface NotificationChannel {
  id: number;
  type: string;
  config: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
}

export async function fetchSettingsApi(): Promise<Setting> {
  return apiFetch<Setting>("/api/settings");
}

export async function updateSettingsApi(params: UpdateSettingsParams): Promise<Setting> {
  return apiFetch<Setting>("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function fetchChannelTypesApi(): Promise<ChannelTypeInfo[]> {
  return apiFetch<ChannelTypeInfo[]>("/api/settings/channel-types");
}

export async function fetchChannelsApi(): Promise<NotificationChannel[]> {
  return apiFetch<NotificationChannel[]>("/api/settings/channels");
}

export async function createChannelApi(params: {
  type: string;
  config: Record<string, unknown>;
}): Promise<NotificationChannel> {
  return apiFetch<NotificationChannel>("/api/settings/channels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function updateChannelApi(
  id: number,
  params: { config?: Record<string, unknown>; enabled?: boolean },
): Promise<NotificationChannel> {
  return apiFetch<NotificationChannel>(`/api/settings/channels/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function deleteChannelApi(id: number): Promise<void> {
  await apiFetch(`/api/settings/channels/${id}`, { method: "DELETE" });
}
