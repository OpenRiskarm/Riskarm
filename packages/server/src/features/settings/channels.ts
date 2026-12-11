import { asc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { notificationChannels } from "../../db/schema";
import { listChannelAdapters, resolveChannelAdapter } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import {
  CHANNEL_NOT_FOUND,
  channelIdParamSchema,
  createChannelSchema,
  type NotificationChannelResponse,
  updateChannelSchema,
} from "./schema";

const factory = createFactory<AppEnv>();

/** チャネル固有設定の検証はアダプタの configSchema に任せる。設定APIは個別のチャネルを知らない */
function validateChannelConfig(type: string, config: unknown) {
  const adapter = resolveChannelAdapter(type);
  if (!adapter) {
    return { ok: false as const, error: `未対応の通知チャネルです: ${type}` };
  }

  const parsed = adapter.configSchema.safeParse(config);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "設定が不正です" };
  }

  return { ok: true as const, config: parsed.data as Record<string, unknown> };
}

/** 利用可能なチャネル種別（UIのセレクト用） */
export const listChannelTypesHandler = factory.createHandlers(async (c) => {
  return c.json(
    listChannelAdapters().map((adapter) => ({
      type: adapter.type,
      label: adapter.label,
      fields: adapter.configFields,
    })),
    200,
  );
});

export const listChannelsHandler = factory.createHandlers(async (c) => {
  const db = c.get("db");
  // 並び順を指定しないと SQLite の都合で変わりうる（画面の並びが揺れる）
  const rows = await db.select().from(notificationChannels).orderBy(asc(notificationChannels.id));
  return c.json<NotificationChannelResponse[]>(rows, 200);
});

export const createChannelHandler = factory.createHandlers(
  zValidator("json", createChannelSchema),
  async (c) => {
    const db = c.get("db");
    const data = c.req.valid("json");

    const validated = validateChannelConfig(data.type, data.config);
    if (!validated.ok) {
      return c.json({ error: validated.error }, 400);
    }

    const [created] = await db
      .insert(notificationChannels)
      .values({
        type: data.type,
        config: validated.config,
        enabled: data.enabled,
        createdAt: new Date().toISOString(),
      })
      .returning();

    return c.json<NotificationChannelResponse>(created, 201);
  },
);

export const updateChannelHandler = factory.createHandlers(
  zValidator("param", channelIdParamSchema),
  zValidator("json", updateChannelSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const data = c.req.valid("json");

    const [existing] = await db
      .select()
      .from(notificationChannels)
      .where(eq(notificationChannels.id, id));
    if (!existing) {
      return c.json({ error: CHANNEL_NOT_FOUND }, 404);
    }

    // 既存行の設定が不正でも「無効化する」操作だけは必ず通す必要がある。
    // 一方で有効化するときは検証する（配信されないチャネルを有効に見せない）。
    const mustValidate = Boolean(data.config) || data.enabled === true;
    let nextConfig = existing.config;
    if (mustValidate) {
      const validated = validateChannelConfig(existing.type, data.config ?? existing.config);
      if (!validated.ok) {
        return c.json({ error: validated.error }, 400);
      }
      nextConfig = validated.config;
    }

    const [updated] = await db
      .update(notificationChannels)
      .set({
        config: nextConfig,
        enabled: data.enabled ?? existing.enabled,
      })
      .where(eq(notificationChannels.id, id))
      .returning();

    return c.json<NotificationChannelResponse>(updated, 200);
  },
);

export const deleteChannelHandler = factory.createHandlers(
  zValidator("param", channelIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const [deleted] = await db
      .delete(notificationChannels)
      .where(eq(notificationChannels.id, id))
      .returning();

    if (!deleted) {
      return c.json({ error: CHANNEL_NOT_FOUND }, 404);
    }

    return c.json({ success: true, id }, 200);
  },
);
