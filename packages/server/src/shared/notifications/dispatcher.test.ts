import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { notificationChannels } from "../../db/schema";
import { asD1Database } from "../../test/create-test-app";
import { createTestDb } from "../../test/test-db";
import { createNotificationDispatcher } from "./dispatcher";
// barrel 経由で読み込み、実運用のアダプタ登録（index.ts の副作用）を再現する
import { listChannelAdapters, resetChannelAdapters } from "./index";
import type { NotificationChannelAdapter, NotificationContext, NotificationEvent } from "./port";

const EVENT: NotificationEvent = {
  kind: "domain.created",
  actor: "member",
  domain: { id: 1, name: "Example" },
};

type SendCall = {
  event: NotificationEvent;
  config: { target: string };
  ctx: NotificationContext;
};

function fakeAdapter(type: string, behaviour?: () => Promise<void>) {
  const calls: SendCall[] = [];
  const adapter: NotificationChannelAdapter<{ target: string }> = {
    type,
    label: type,
    configSchema: z.object({ target: z.string().min(1) }),
    configFields: [{ name: "target", label: "送信先", type: "text" }],
    async send(event, config, ctx) {
      if (behaviour) await behaviour();
      calls.push({ event, config, ctx });
    },
  };
  return {
    adapter,
    calls,
    get sent() {
      return calls.map((call) => call.event);
    },
  };
}

// 実運用の登録内容（index.ts の registerChannelAdapter 群）を退避しておき、
// アダプタが増えてもこのテストの後始末が取りこぼさないようにする。
const registeredAdapters = listChannelAdapters();

afterEach(() => {
  resetChannelAdapters(registeredAdapters);
  vi.restoreAllMocks();
});

async function setup(rows: (typeof notificationChannels.$inferInsert)[]) {
  const { db } = createTestDb();
  if (rows.length > 0) {
    await db.insert(notificationChannels).values(rows);
  }
  return createNotificationDispatcher(asD1Database(db), "https://riskarm.test");
}

describe("createNotificationDispatcher", () => {
  it("有効なチャネルすべてへ配信する", async () => {
    const a = fakeAdapter("alpha");
    const b = fakeAdapter("beta");
    resetChannelAdapters([a.adapter, b.adapter]);

    const dispatcher = await setup([
      { type: "alpha", config: { target: "a" }, enabled: true, createdAt: "2026-01-01" },
      { type: "beta", config: { target: "b" }, enabled: true, createdAt: "2026-01-01" },
    ]);

    await dispatcher.publish(EVENT);

    // イベント・そのチャネル自身の設定・baseUrl がアダプタへ正しく渡ること
    expect(a.calls).toEqual([
      { event: EVENT, config: { target: "a" }, ctx: { baseUrl: "https://riskarm.test" } },
    ]);
    expect(b.calls).toEqual([
      { event: EVENT, config: { target: "b" }, ctx: { baseUrl: "https://riskarm.test" } },
    ]);
  });

  it("無効化されたチャネルには配信しない", async () => {
    const a = fakeAdapter("alpha");
    resetChannelAdapters([a.adapter]);

    const dispatcher = await setup([
      { type: "alpha", config: { target: "a" }, enabled: false, createdAt: "2026-01-01" },
    ]);

    await dispatcher.publish(EVENT);
    expect(a.sent).toEqual([]);
  });

  it("あるチャネルが失敗しても他チャネルへの配信は続行する（依存性逆転の実証）", async () => {
    const failing = fakeAdapter("failing", async () => {
      throw new Error("webhook down");
    });
    const healthy = fakeAdapter("healthy");
    resetChannelAdapters([failing.adapter, healthy.adapter]);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dispatcher = await setup([
      { type: "failing", config: { target: "x" }, enabled: true, createdAt: "2026-01-01" },
      { type: "healthy", config: { target: "y" }, enabled: true, createdAt: "2026-01-01" },
    ]);

    // publish 自体は reject しない（業務処理を巻き込まない）
    await expect(dispatcher.publish(EVENT)).resolves.toBeUndefined();

    expect(healthy.sent).toEqual([EVENT]);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("未登録の種別は握りつぶさずログに残す", async () => {
    resetChannelAdapters([]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const dispatcher = await setup([
      { type: "unknown", config: {}, enabled: true, createdAt: "2026-01-01" },
    ]);
    await expect(dispatcher.publish(EVENT)).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("未登録のチャネル種別"));
  });

  it("設定が不正なチャネルは送信せずログに残す", async () => {
    const a = fakeAdapter("alpha");
    resetChannelAdapters([a.adapter]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const dispatcher = await setup([
      { type: "alpha", config: { wrong: "shape" }, enabled: true, createdAt: "2026-01-01" },
    ]);
    await dispatcher.publish(EVENT);

    expect(a.sent).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("チャネル設定が不正です"),
      expect.anything(),
    );
  });

  it("チャネルが1件も無ければどのアダプタも呼ばない", async () => {
    const a = fakeAdapter("alpha");
    resetChannelAdapters([a.adapter]);

    const dispatcher = await setup([]);
    await expect(dispatcher.publish(EVENT)).resolves.toBeUndefined();
    expect(a.calls).toEqual([]);
  });
});
