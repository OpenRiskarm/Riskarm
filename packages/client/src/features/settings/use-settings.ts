import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MutationFeedback } from "../../shared/api/query-client";
import { settingsKeys } from "../../shared/api/query-keys";
import {
  createChannelApi,
  deleteChannelApi,
  fetchChannelsApi,
  fetchChannelTypesApi,
  fetchSettingsApi,
  type UpdateSettingsParams,
  updateChannelApi,
  updateSettingsApi,
} from "./api";

// 設定の保存で settingsKeys.all ごと無効にするので、通知チャネルのキーもその下に置く
const channelsKey = [...settingsKeys.all, "channels"] as const;
const channelTypesKey = [...settingsKeys.all, "channel-types"] as const;

export function useSettingsQuery() {
  return useQuery({
    queryKey: settingsKeys.all,
    queryFn: () => fetchSettingsApi(),
  });
}

export function useUpdateSettingsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: UpdateSettingsParams) => updateSettingsApi(params),
    // 保存の結果は設定の画面の保存の行に示す
    meta: { errorMessage: "設定の保存に失敗しました" },
    onSuccess: (updated) => {
      queryClient.setQueryData(settingsKeys.all, updated);
      queryClient.invalidateQueries({ queryKey: settingsKeys.all });
    },
  });
}

export function useChannelTypesQuery() {
  return useQuery({
    queryKey: channelTypesKey,
    queryFn: () => fetchChannelTypesApi(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useChannelsQuery() {
  return useQuery({
    queryKey: channelsKey,
    queryFn: () => fetchChannelsApi(),
  });
}

function useChannelMutation<TArgs>(
  mutationFn: (args: TArgs) => Promise<unknown>,
  meta: MutationFeedback,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn,
    meta,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: channelsKey }),
  });
}

export function useCreateChannelMutation() {
  return useChannelMutation(
    (args: { type: string; config: Record<string, unknown> }) => createChannelApi(args),
    {
      successMessage: "通知チャネルを追加しました",
      errorMessage: "通知チャネルの追加に失敗しました",
    },
  );
}

interface UpdateChannelArgs {
  id: number;
  config?: Record<string, unknown>;
  enabled?: boolean;
}

export function useUpdateChannelMutation() {
  return useChannelMutation(
    (args: UpdateChannelArgs) =>
      updateChannelApi(args.id, { config: args.config, enabled: args.enabled }),
    {
      // 有効・無効の切り替えは、Switch の横に保存の結果を示す
      successMessage: (_channel: unknown, { enabled }: UpdateChannelArgs) =>
        enabled === undefined ? "通知チャネルを更新しました" : undefined,
      errorMessage: "通知チャネルの更新に失敗しました",
    },
  );
}

export function useDeleteChannelMutation() {
  return useChannelMutation((id: number) => deleteChannelApi(id), {
    successMessage: "通知チャネルを削除しました",
    errorMessage: "通知チャネルの削除に失敗しました",
  });
}
