import type { NotificationChannelAdapter } from "./port";

/**
 * 通知チャネルのレジストリ。Slack やメールは NotificationChannelAdapter を実装して registerChannelAdapter で登録する
 * （feature ハンドラと設定APIは変更しない）。
 */
const adapters = new Map<string, NotificationChannelAdapter>();

export function registerChannelAdapter(adapter: NotificationChannelAdapter): void {
  adapters.set(adapter.type, adapter);
}

export function resolveChannelAdapter(type: string): NotificationChannelAdapter | undefined {
  return adapters.get(type);
}

export function listChannelAdapters(): NotificationChannelAdapter[] {
  return [...adapters.values()];
}

/** テスト用: 登録内容を差し替える */
export function resetChannelAdapters(next: NotificationChannelAdapter[]): void {
  adapters.clear();
  for (const adapter of next) {
    adapters.set(adapter.type, adapter);
  }
}
