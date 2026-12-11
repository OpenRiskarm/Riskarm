import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const CHANNEL_NOT_FOUND = "通知チャネルが見つかりません";

export const channelIdParamSchema = z.object({ id: positiveId("ID") });

export const createChannelSchema = z.object({
  type: z.string().trim().min(1, "通知チャネルの種別を選択してください"),
  /** 種別ごとの検証はアダプタの configSchema が行う */
  config: z.record(z.string(), z.unknown()),
  enabled: z.boolean().default(true),
});

export const updateChannelSchema = z.object({
  /** 置換する。省略した場合だけ既存値を保つ */
  config: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
});

export type NotificationChannelResponse = {
  id: number;
  type: string;
  config: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
};
