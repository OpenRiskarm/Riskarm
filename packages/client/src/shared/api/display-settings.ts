import { apiFetch } from "./client";

// 表示用の設定は Finding のタイトルの表示（shared の finding-content）でも使うので feature の外に置く

/** 一般のユーザーの画面で使う設定 */
export interface DisplaySetting {
  notFoundPrefix: string;
}

export async function fetchDisplaySettingsApi(): Promise<DisplaySetting> {
  return apiFetch<DisplaySetting>("/api/settings/display");
}
