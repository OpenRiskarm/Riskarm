import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppEnv } from "../../app";
import { actorName, notify } from "./index";
import type { NotificationEvent, NotificationPort } from "./port";

const EVENT: NotificationEvent = {
  kind: "auth.logout",
  actor: "alice",
};

function appWith(notifications?: NotificationPort) {
  const app = new Hono<AppEnv>();
  app.get("/", (c) => {
    if (notifications) {
      c.set("notifications", notifications);
    }
    notify(c, EVENT);
    return c.json({ ok: true });
  });
  return app;
}

describe("notify", () => {
  it("配信の完了を待たずに応答する", async () => {
    let resolvePublish: () => void = () => {};
    const publish = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePublish = resolve;
        }),
    );

    const res = await appWith({ publish }).request("/");

    // publish が未解決でも応答が返ること（通知が業務処理を止めない）
    expect(res.status).toBe(200);
    expect(publish).toHaveBeenCalledWith(EVENT);
    resolvePublish();
  });

  it("配信が失敗しても応答は成功し、失敗はログに残る", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const publish = vi.fn(async () => {
      throw new Error("webhook down");
    });

    const res = await appWith({ publish }).request("/");
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled());

    expect(res.status).toBe(200);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("配信処理が失敗しました"),
      expect.any(Error),
    );
    errorSpy.mockRestore();
  });

  it("通知先が未配線でも落ちない", async () => {
    const res = await appWith(undefined).request("/");
    expect(res.status).toBe(200);
  });
});

describe("actorName", () => {
  it("未認証時は unknown にフォールバックする", async () => {
    const app = new Hono<AppEnv>();
    app.get("/anon", (c) => c.text(actorName(c)));
    app.get("/user", (c) => {
      c.set("user", { id: 1, username: "alice", isAdmin: false });
      return c.text(actorName(c));
    });

    expect(await (await app.request("/anon")).text()).toBe("unknown");
    expect(await (await app.request("/user")).text()).toBe("alice");
  });
});
