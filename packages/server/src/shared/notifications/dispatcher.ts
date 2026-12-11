import { eq } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { notificationChannels } from "../../db/schema";
import type { NotificationEvent, NotificationPort } from "./port";
import { resolveChannelAdapter } from "./registry";

/**
 * 有効な通知チャネルへイベントを配信する。個々のチャネルの失敗は他のチャネルにも業務処理にも波及させない
 * （通知が失敗しても Finding の保存は成功させる）。
 */
export function createNotificationDispatcher(
  db: AppEnv["Variables"]["db"],
  baseUrl: string,
): NotificationPort {
  return {
    async publish(event: NotificationEvent): Promise<void> {
      let channels: (typeof notificationChannels.$inferSelect)[];
      try {
        channels = await db
          .select()
          .from(notificationChannels)
          .where(eq(notificationChannels.enabled, true));
      } catch (err) {
        console.error("[notifications] チャネル設定の読み込みに失敗しました:", err);
        return;
      }

      await Promise.all(
        channels.map(async (channel) => {
          const adapter = resolveChannelAdapter(channel.type);
          if (!adapter) {
            console.error(
              `[notifications] 未登録のチャネル種別です: ${channel.type} (id=${channel.id})`,
            );
            return;
          }

          const parsed = adapter.configSchema.safeParse(channel.config);
          if (!parsed.success) {
            console.error(
              `[notifications] チャネル設定が不正です (type=${channel.type}, id=${channel.id}):`,
              parsed.error.message,
            );
            return;
          }

          try {
            await adapter.send(event, parsed.data, { baseUrl });
          } catch (err) {
            console.error(
              `[notifications] 送信に失敗しました (type=${channel.type}, id=${channel.id}):`,
              err,
            );
          }
        }),
      );
    },
  };
}
