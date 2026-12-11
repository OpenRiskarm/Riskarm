import { describe, expect, it } from "vitest";
import { notificationChannels } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { settings as settingsRouter } from "./index";

const WEBHOOK = "https://discord.com/api/webhooks/12345/abcdef";

async function createApp() {
  const { app, db } = createTestApp({ routes: { "/api/settings": settingsRouter } });
  await seedUsers(db, [MEMBER, ADMIN]);
  return { app, db };
}

async function post(app: Awaited<ReturnType<typeof createApp>>["app"], body: unknown) {
  return app.request("/api/settings/channels", {
    method: "POST",
    headers: {
      Authorization: await getAuthHeader(ADMIN),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("通知チャネル管理API", () => {
  it("管理者以外は操作できない", async () => {
    const { app } = await createApp();
    const memberHeader = await getAuthHeader(MEMBER);

    const list = await app.request("/api/settings/channels", {
      headers: { Authorization: memberHeader },
    });
    expect(list.status).toBe(403);

    const create = await app.request("/api/settings/channels", {
      method: "POST",
      headers: { Authorization: memberHeader, "Content-Type": "application/json" },
      body: JSON.stringify({ type: "discord", config: { webhookUrl: WEBHOOK } }),
    });
    expect(create.status).toBe(403);

    const update = await app.request("/api/settings/channels/1", {
      method: "PUT",
      headers: { Authorization: memberHeader, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    expect(update.status).toBe(403);

    const remove = await app.request("/api/settings/channels/1", {
      method: "DELETE",
      headers: { Authorization: memberHeader },
    });
    expect(remove.status).toBe(403);

    const unauth = await app.request("/api/settings/channels");
    expect(unauth.status).toBe(401);
  });

  it("利用可能なチャネル種別を返す（UIはこの一覧だけを知っていればよい）", async () => {
    const { app } = await createApp();
    const res = await app.request("/api/settings/channel-types", {
      headers: { Authorization: await getAuthHeader(ADMIN) },
    });

    expect(res.status).toBe(200);
    // UI は種別と入力欄の記述だけを受け取り、チャネル固有の知識を持たない
    expect(await readJson(res)).toContainEqual(
      expect.objectContaining({
        type: "discord",
        label: "Discord",
        fields: [expect.objectContaining({ name: "webhookUrl", type: "url" })],
      }),
    );
  });

  it("チャネルを登録・一覧・更新・削除できる", async () => {
    const { app, db } = await createApp();

    const created = await post(app, { type: "discord", config: { webhookUrl: WEBHOOK } });
    expect(created.status).toBe(201);
    const channel = await readJson(created);
    expect(channel.type).toBe("discord");
    expect(channel.enabled).toBe(true);
    expect(channel.config).toEqual({ webhookUrl: WEBHOOK });

    const list = await app.request("/api/settings/channels", {
      headers: { Authorization: await getAuthHeader(ADMIN) },
    });
    const listed = await readJson(list);
    expect(listed.length).toBe(1);
    // JSON カラムの往復（保存時に文字列化、取得時にパース）が壊れていないこと
    expect(listed[0].config).toEqual({ webhookUrl: WEBHOOK });

    const updated = await app.request(`/api/settings/channels/${channel.id}`, {
      method: "PUT",
      headers: {
        Authorization: await getAuthHeader(ADMIN),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ enabled: false }),
    });
    expect(updated.status).toBe(200);
    expect((await readJson(updated)).enabled).toBe(false);

    const deleted = await app.request(`/api/settings/channels/${channel.id}`, {
      method: "DELETE",
      headers: { Authorization: await getAuthHeader(ADMIN) },
    });
    expect(deleted.status).toBe(200);
    expect(await db.select().from(notificationChannels)).toHaveLength(0);
  });

  it("チャネル固有の設定はアダプタのスキーマで検証される", async () => {
    const { app } = await createApp();

    // Discord の webhook URL ホスト制限はアダプタ側が持つ
    const badHost = await post(app, {
      type: "discord",
      config: { webhookUrl: "https://example.com/webhook" },
    });
    expect(badHost.status).toBe(400);
    expect((await readJson(badHost)).error).toContain("Discord Webhook URL");

    const missing = await post(app, { type: "discord", config: {} });
    expect(missing.status).toBe(400);
  });

  it("設定が不正な既存チャネルでも無効化はできる", async () => {
    const { app, db } = await createApp();
    // アダプタの検証を通らない設定が何らかの経路で残っていても、
    // 「止める」操作だけは必ず通らなければ運用できない
    await db.insert(notificationChannels).values({
      id: 5,
      type: "discord",
      config: { webhookUrl: "https://example.com/legacy" },
      enabled: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await app.request("/api/settings/channels/5", {
      method: "PUT",
      headers: {
        Authorization: await getAuthHeader(ADMIN),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ enabled: false }),
    });

    expect(res.status).toBe(200);
    expect((await readJson(res)).enabled).toBe(false);

    // ただし有効化は拒否する（配信されないチャネルを有効に見せない）
    const reEnable = await app.request("/api/settings/channels/5", {
      method: "PUT",
      headers: {
        Authorization: await getAuthHeader(ADMIN),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ enabled: true }),
    });
    expect(reEnable.status).toBe(400);
  });

  it("未登録の種別は拒否される", async () => {
    const { app } = await createApp();
    const res = await post(app, { type: "telegram", config: { token: "x" } });

    expect(res.status).toBe(400);
    expect((await readJson(res)).error).toContain("telegram");
  });

  it("存在しないチャネルの更新・削除は 404", async () => {
    const { app } = await createApp();
    const header = await getAuthHeader(ADMIN);

    const update = await app.request("/api/settings/channels/999", {
      method: "PUT",
      headers: { Authorization: header, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    expect(update.status).toBe(404);

    const remove = await app.request("/api/settings/channels/999", {
      method: "DELETE",
      headers: { Authorization: header },
    });
    expect(remove.status).toBe(404);
  });
});
