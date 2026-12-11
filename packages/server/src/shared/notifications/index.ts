import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { discordChannelAdapter } from "./adapters/discord";
import type { NotificationEvent } from "./port";
import { registerChannelAdapter } from "./registry";

export { createNotificationDispatcher } from "./dispatcher";
export type {
  NotificationChannelAdapter,
  NotificationContext,
  NotificationEvent,
  NotificationPort,
} from "./port";
export {
  listChannelAdapters,
  registerChannelAdapter,
  resetChannelAdapters,
  resolveChannelAdapter,
} from "./registry";

// Slack やメールを追加するときはここで登録する
registerChannelAdapter(discordChannelAdapter);

/**
 * イベントを送出する。レスポンスを遅らせないため waitUntil に載せ、
 * 通知の失敗が業務処理を巻き込まないよう、ここでも例外を捕まえる。
 */
export function notify(c: Context<AppEnv>, event: NotificationEvent): void {
  const notifications = c.get("notifications");
  if (!notifications) {
    return;
  }

  const promise = notifications.publish(event).catch((err) => {
    console.error("[notifications] 配信処理が失敗しました:", err);
  });

  // executionCtx はテスト環境などで存在しない。getter だけを try で包み、
  // waitUntil 自体の失敗（＝配信が完了前に破棄される）は握りつぶさずログに出す。
  let waitUntil: ((promise: Promise<unknown>) => void) | undefined;
  try {
    const executionCtx = c.executionCtx;
    waitUntil = executionCtx.waitUntil.bind(executionCtx);
  } catch {
    return;
  }

  try {
    waitUntil(promise);
  } catch (err) {
    console.error("[notifications] waitUntil への登録に失敗しました:", err);
  }
}

/** ハンドラから実行者名を取り出す（未認証時のフォールバックを統一） */
export function actorName(c: Context<AppEnv>): string {
  return c.get("user")?.username ?? "unknown";
}
