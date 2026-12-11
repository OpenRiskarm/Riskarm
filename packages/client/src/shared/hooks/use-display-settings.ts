import { useQuery } from "@tanstack/react-query";
import { fetchDisplaySettingsApi } from "../api/display-settings";
import { settingsKeys } from "../api/query-keys";

/**
 * 画面を移るたびに D1 を読まないよう、取り直さずに使い続ける。
 * 管理者が設定を保存したときは settingsKeys.all ごと無効になり、他のユーザーには次の読み込みで反映される
 */
export function useDisplaySettingsQuery() {
  return useQuery({
    queryKey: settingsKeys.display,
    queryFn: () => fetchDisplaySettingsApi(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}
