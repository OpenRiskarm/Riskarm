import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../app";
import { createTestEnv } from "../test/create-test-app";
import { signAttachmentUrlsInResponse } from "./attachment-urls";

const KEY = "00000000-0000-0000-0000-0000000000cc.png";
const PLAIN_URL = `/api/attachments/${KEY}`;

function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const env = createTestEnv();
  app.use("/*", async (c, next) => {
    c.env = env;
    await next();
  });
  app.use("/api/*", signAttachmentUrlsInResponse);
  return app;
}

describe("signAttachmentUrlsInResponse", () => {
  it("JSON 応答の入れ子の添付URLにも署名を付ける", async () => {
    const app = createApp();
    app.get("/api/nested", (c) => c.json({ items: [{ steps: [`![図1](${PLAIN_URL})`] }] }));

    const res = await app.request("/api/nested");
    const body = (await res.json()) as { items: { steps: string[] }[] };
    expect(body.items[0].steps[0]).toMatch(/\?exp=\d+&sig=/);
  });

  it("JSON 以外の応答は素通しする", async () => {
    const app = createApp();
    const bytes = new TextEncoder().encode("binary-image-data");
    app.get("/api/binary", () => new Response(bytes, { headers: { "Content-Type": "image/png" } }));

    const res = await app.request("/api/binary");
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(await res.text()).toBe("binary-image-data");
  });

  it("本体の無い応答 (204) を壊さない", async () => {
    const app = createApp();
    app.post("/api/empty", (c) => c.body(null, 204));

    const res = await app.request("/api/empty", { method: "POST" });
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
  });

  it("エラー応答の本文を読めるまま保つ（body の二重消費をしない）", async () => {
    const app = createApp();
    app.get("/api/error", (c) => c.json({ error: "だめ" }, 400));

    const res = await app.request("/api/error");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "だめ" });
  });

  it("差し替え後も Content-Length が本文と矛盾しない", async () => {
    const app = createApp();
    app.get("/api/with-length", (_c) => {
      const body = JSON.stringify({ description: `![図1](${PLAIN_URL})` });
      return new Response(body, {
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(body.length),
        },
      });
    });

    const res = await app.request("/api/with-length");
    const text = await res.text();
    const contentLength = res.headers.get("Content-Length");
    expect(text).toContain("sig=");
    expect(contentLength === null || Number(contentLength) === text.length).toBe(true);
  });
});
