import { INTERNAL_SERVER_ERROR } from "@riskarm/shared";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { type AppEnv, createApp, resolveAppBaseUrl } from "./app";
import { MemoryStorageAdapter } from "./shared/storage/adapter";
import { zValidator } from "./shared/validator";
import { asD1Database, createMockNotifications, createTestEnv } from "./test/create-test-app";
import { createTestDb } from "./test/test-db";

/** createApp() のバインディングから Variables への配線を検証する。フィーチャのテストはオーバーライドで注入するため、この配線はここでしか通らない */
function probeApp(app: ReturnType<typeof createApp>) {
  app.get("/__probe", (c) =>
    c.json({
      hasDb: Boolean(c.get("db")),
      hasStorage: Boolean(c.get("storage")),
      hasNotifications: Boolean(c.get("notifications")),
      hasPdfRenderer: Boolean(c.get("pdfRenderer")),
    }),
  );
  return app;
}

describe("resolveAppBaseUrl", () => {
  it("APP_BASE_URL が設定されていればそのオリジンを使う", () => {
    expect(
      resolveAppBaseUrl({
        APP_BASE_URL: "https://riskarm.example/",
      } as AppEnv["Bindings"]),
    ).toBe("https://riskarm.example");
  });

  it("未設定なら空文字を返す（Host ヘッダは信用しない）", () => {
    // Host は攻撃者が指定できる。フォールバックすると
    // 「正規の通知に見えるフィッシングリンク」を誰でも発火できてしまう。
    expect(resolveAppBaseUrl({} as AppEnv["Bindings"])).toBe("");
    expect(resolveAppBaseUrl(undefined)).toBe("");
  });

  it("サブパス配信のパスを保持する", () => {
    expect(
      resolveAppBaseUrl({
        APP_BASE_URL: "https://riskarm.example/riskarm/",
      } as AppEnv["Bindings"]),
    ).toBe("https://riskarm.example/riskarm");
  });

  it("不正な APP_BASE_URL は無視してログに残す", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(resolveAppBaseUrl({ APP_BASE_URL: "not a url" } as AppEnv["Bindings"])).toBe("");
    // http(s) 以外は URL としては妥当だが origin が "null" になるため弾く
    expect(resolveAppBaseUrl({ APP_BASE_URL: "javascript:x" } as AppEnv["Bindings"])).toBe("");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("APP_BASE_URL"));
    errorSpy.mockRestore();
  });
});

describe("createApp X-Robots-Tag", () => {
  it("正常な応答とエラーの応答の両方に付ける", async () => {
    const app = createApp();
    app.get("/api/__ok", (c) => c.json({}));
    app.get("/api/__fail", () => {
      throw new Error("boom");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    for (const path of ["/api/__ok", "/api/__fail"]) {
      const res = await app.request(path, {}, createTestEnv());
      expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow, noarchive");
    }
    errorSpy.mockRestore();
  });
});

describe("createApp error handling", () => {
  it("Hono が投げる HTTPException も { error } の形で返す（壊れた JSON 本文など）", async () => {
    const app = createApp();
    app.post("/api/__echo", zValidator("json", z.object({ name: z.string() })), (c) =>
      c.json(c.req.valid("json")),
    );

    const res = await app.request(
      "/api/__echo",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" },
      createTestEnv(),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "リクエストの本文を JSON として読み取れません" });
  });

  it("zod の既定のエラー文を日本語で返す", async () => {
    const app = createApp();
    app.get("/api/__items/:id", zValidator("param", z.object({ id: z.number() })), (c) =>
      c.json(c.req.valid("param")),
    );

    const res = await app.request("/api/__items/abc", {}, createTestEnv());
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/数値/);
  });

  it("想定外の例外はログに残し、内部の詳細を出さずに 500 を返す", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createApp();
    app.get("/api/__boom", () => {
      throw new Error("secret detail");
    });

    const res = await app.request("/api/__boom", {}, createTestEnv());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: INTERNAL_SERVER_ERROR });
    expect(errorSpy).toHaveBeenCalledWith(expect.any(Error));
    errorSpy.mockRestore();
  });
});

describe("createApp wiring", () => {
  it("resolves db / storage / discord from bindings when no override is given", async () => {
    const app = probeApp(createApp());

    const env: AppEnv["Bindings"] = {
      ...createTestEnv(),
      // drizzle(c.env.DB) はクエリ実行時まで D1 に触れないため、識別可能なスタブで足りる
      DB: { prepare: () => ({}) } as unknown as D1Database,
      BUCKET: {} as unknown as R2Bucket,
      BROWSER: {} as unknown as Fetcher,
    };

    const res = await app.request("/__probe", {}, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      hasDb: true,
      hasStorage: true,
      hasNotifications: true,
      hasPdfRenderer: true,
    });
  });

  it("does not wire db or storage when the bindings are absent", async () => {
    const app = probeApp(createApp());

    const res = await app.request("/__probe", {}, {
      JWT_SECRET: "x",
    } as unknown as AppEnv["Bindings"]);

    expect(await res.json()).toEqual({
      hasDb: false,
      hasStorage: false,
      hasNotifications: false,
      hasPdfRenderer: false,
    });
  });

  it("prefers explicit overrides over the bindings", async () => {
    const { db } = createTestDb();
    const storage = new MemoryStorageAdapter();
    const notifications = createMockNotifications();

    const app = createApp({ db: asD1Database(db), storage, notifications });
    app.get("/__probe", (c) =>
      c.json({
        sameStorage: c.get("storage") === storage,
        sameNotifications: c.get("notifications") === notifications,
      }),
    );

    // バインディングがあってもオーバーライドが勝つこと
    const res = await app.request("/__probe", {}, createTestEnv());
    expect(await res.json()).toEqual({ sameStorage: true, sameNotifications: true });
  });
});
