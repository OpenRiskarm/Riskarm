import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

// index.html の初期化スクリプトも同じキーを読む
const THEME_STORAGE_KEY = "riskarm:theme";

const listeners = new Set<() => void>();

const readTheme = (): Theme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** テーマを `<html data-theme>` に反映して保存し、次回の初期表示にも使う */
export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  for (const listener of listeners) listener();
  // 保存できない環境（ストレージ無効化など）でも、表示中の画面の切り替えは行う
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (error) {
    console.error("テーマの設定を保存できませんでした", error);
  }
}

/** 現在のテーマ。初期値は index.html のスクリプトが描画前に決める */
export const useTheme = (): Theme => useSyncExternalStore(subscribe, readTheme);
