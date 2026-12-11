import { type UploadResponse, uploadResponseSchema } from "@riskarm/shared";
import { describe, expect, it, vi } from "vitest";
import { signAttachmentKey } from "../../shared/attachment-signing";
import { MemoryStorageAdapter } from "../../shared/storage/adapter";
import type { StoragePort } from "../../shared/storage/port";
import {
  createTestApp,
  getToken,
  readJson,
  TEST_ATTACHMENT_SIGNING_KEY,
} from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";
import { attachments } from "./index";
import { isEtagMatch } from "./schema";

async function createAttachmentsTestApp(options?: {
  withoutStorage?: boolean;
  storageOverride?: StoragePort;
}) {
  const memoryStorage = options?.storageOverride ?? new MemoryStorageAdapter();
  const { app, db, sqlite } = createTestApp({
    routes: { "/api/attachments": attachments },
    storage: options?.withoutStorage ? undefined : memoryStorage,
  });

  await seedUsers(db, [
    {
      id: 1,
      username: "uploader",
      isAdmin: false,
    },
  ]);

  const token = await getToken({ id: 1, username: "uploader", isAdmin: false });

  return { app, token, memoryStorage, db, sqlite };
}

describe("Attachments Feature (R2 Storage)", () => {
  it("POST /api/attachments uploads PNG and returns validated response schema", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const formData = new FormData();
    const blob = new Blob(["fake-png-data"], { type: "image/png" });
    formData.append("file", blob, "test.png");

    const res = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    expect(res.status).toBe(201);
    const json = await readJson(res);
    const data: UploadResponse = uploadResponseSchema.parse(json);
    expect(data.key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/i,
    );
    // 署名はレスポンス境界のミドルウェアが付与する。
    // 貼り付け直後のプレビューを <img> で表示できるようにするため、ここでも付く。
    expect(data.url).toContain(`/api/attachments/${data.key}?exp=`);
    expect(data.url).toContain("&sig=");
  });

  it("POST /api/attachments uploads JPEG (.jpg) and returns validated response schema", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const formData = new FormData();
    const blob = new Blob(["fake-jpeg-data"], { type: "image/jpeg" });
    formData.append("file", blob, "photo.jpeg");

    const res = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    expect(res.status).toBe(201);
    const data = uploadResponseSchema.parse(await readJson(res));
    expect(data.key).toMatch(/\.jpg$/i);
    expect(data.url).toContain(`/api/attachments/${data.key}?exp=`);
    expect(data.url).toContain("&sig=");
  });

  it("POST /api/attachments supports GIF and WebP", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const formDataWebp = new FormData();
    formDataWebp.append("file", new Blob(["fake-webp-data"], { type: "image/webp" }), "photo.webp");

    const resWebp = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formDataWebp,
    });
    expect(resWebp.status).toBe(201);
    const dataWebp = uploadResponseSchema.parse(await readJson(resWebp));
    expect(dataWebp.key).toMatch(/\.webp$/i);

    const formDataGif = new FormData();
    formDataGif.append("file", new Blob(["fake-gif-data"], { type: "image/gif" }), "anim.gif");

    const resGif = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formDataGif,
    });
    expect(resGif.status).toBe(201);
    const dataGif = uploadResponseSchema.parse(await readJson(resGif));
    expect(dataGif.key).toMatch(/\.gif$/i);
  });

  it("SVG を受け付け、直接開いてもスクリプトが動かないよう CSP の sandbox を付けて返す", async () => {
    const { app, token } = await createAttachmentsTestApp();
    const formData = new FormData();
    formData.append("file", new Blob(["<svg/>"], { type: "image/svg+xml" }), "logo.svg");

    const upload = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    expect(upload.status).toBe(201);
    const { key } = uploadResponseSchema.parse(await readJson(upload));
    expect(key).toMatch(/\.svg$/);

    const res = await app.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(res.headers.get("Content-Security-Policy")).toMatch(/\bsandbox\b/);
  });

  it("POST /api/attachments rejects non-image MIME types", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const formData = new FormData();
    formData.append("file", new Blob(["hello text"], { type: "text/plain" }), "test.txt");

    const res = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    expect(res.status).toBe(400);
  });

  it("POST /api/attachments は Object.prototype のキー名を MIME 型として受理しない", async () => {
    const { app, token, memoryStorage } = await createAttachmentsTestApp();
    const putSpy = vi.spyOn(memoryStorage, "put");

    const formData = new FormData();
    formData.append("file", new File(["x"], "x.bin", { type: "constructor" }));

    const res = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    expect(res.status).toBe(400);
    expect(putSpy).not.toHaveBeenCalled();
  });

  it("POST /api/attachments requires authentication", async () => {
    const { app } = await createAttachmentsTestApp();

    const formData = new FormData();
    formData.append("file", new Blob(["data"], { type: "image/png" }));

    const res = await app.request("/api/attachments", {
      method: "POST",
      body: formData,
    });

    expect(res.status).toBe(401);
  });

  it("POST /api/attachments rejects oversized Content-Length header early", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const formData = new FormData();
    formData.append("file", new Blob(["tiny"], { type: "image/png" }), "tiny.png");

    const res = await app.request("/api/attachments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Length": String(10 * 1024 * 1024 + 1024 * 1024),
      },
      body: formData,
    });

    expect(res.status).toBe(413);
  });

  it("POST /api/attachments rejects files larger than 10MB", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const oversizedBlob = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "image/png" });
    const formData = new FormData();
    formData.append("file", oversizedBlob, "large.png");

    const res = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    expect(res.status).toBe(413);
  });

  it("POST /api/attachments rejects empty files or missing fields", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const emptyFormData = new FormData();
    emptyFormData.append("file", new Blob([], { type: "image/png" }), "empty.png");

    const emptyRes = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: emptyFormData,
    });
    expect(emptyRes.status).toBe(400);

    const noFieldFormData = new FormData();
    noFieldFormData.append("other_field", "some-value");

    const noFieldRes = await app.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: noFieldFormData,
    });
    expect(noFieldRes.status).toBe(400);
  });

  it("POST /api/attachments returns 400 for invalid form data body", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const res = await app.request("/api/attachments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "multipart/form-data; boundary=missing-content",
      },
      body: "not-valid-multipart-data",
    });

    expect(res.status).toBe(400);
  });

  it("POST /api/attachments returns 500 when storage is unavailable or put fails", async () => {
    const { app: appWithoutStorage, token } = await createAttachmentsTestApp({
      withoutStorage: true,
    });

    const formData = new FormData();
    formData.append("file", new Blob(["data"], { type: "image/png" }), "test.png");

    const resNoStorage = await appWithoutStorage.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    expect(resNoStorage.status).toBe(500);

    const failingStorage: StoragePort = {
      put: vi.fn().mockRejectedValue(new Error("disk error")),
      get: vi.fn(),
      delete: vi.fn(),
    };
    const { app: appFailing } = await createAttachmentsTestApp({
      storageOverride: failingStorage,
    });

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const resFailing = await appFailing.request("/api/attachments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    expect(resFailing.status).toBe(500);
    // 原因を握りつぶさず、調査できるだけの情報をログに残す
    expect(consoleError).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ mimeType: "image/png", size: 4 }),
      expect.objectContaining({ message: "disk error" }),
    );
    consoleError.mockRestore();
  });

  it("POST /api/attachments は不正なフォームデータの原因をログに残す", async () => {
    const { app, token } = await createAttachmentsTestApp();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await app.request("/api/attachments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "multipart/form-data; boundary=missing-content",
      },
      body: "not-valid-multipart-data",
    });
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.anything());
    consoleError.mockRestore();
  });

  it("GET /api/attachments/:key は Bearer と署名付きURLを受理し、素のURLは 401", async () => {
    const { app, token, memoryStorage } = await createAttachmentsTestApp();

    const key = "00000000-0000-0000-0000-000000000001.png";
    const binaryData = new TextEncoder().encode("binary-image-data");
    await memoryStorage.put(key, binaryData, "image/png");

    const resHeader = await app.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(resHeader.status).toBe(200);
    expect(resHeader.headers.get("Content-Type")).toBe("image/png");
    expect(resHeader.headers.get("Content-Length")).toBe(String(binaryData.byteLength));
    expect(resHeader.headers.get("Cache-Control")).toContain("private");
    expect(resHeader.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await resHeader.text()).toBe("binary-image-data");

    const signedUrl = await signAttachmentKey(key, TEST_ATTACHMENT_SIGNING_KEY);
    const resSigned = await app.request(signedUrl);
    expect(resSigned.status).toBe(200);
    expect(await resSigned.text()).toBe("binary-image-data");

    const resUnauth = await app.request(`/api/attachments/${key}`);
    expect(resUnauth.status).toBe(401);

    // セッションJWTをクエリに載せる経路は塞がれている（ログ/Referer 流出防止）
    const resQueryToken = await app.request(`/api/attachments/${key}?token=${token}`);
    expect(resQueryToken.status).toBe(401);

    const expiredUrl = await signAttachmentKey(
      key,
      TEST_ATTACHMENT_SIGNING_KEY,
      Math.floor(Date.now() / 1000) - 1,
    );
    const resExpired = await app.request(expiredUrl);
    expect(resExpired.status).toBe(401);

    // 別キーの署名を流用 -> 401
    const otherKey = "00000000-0000-0000-0000-0000000000ff.png";
    const otherSigned = await signAttachmentKey(otherKey, TEST_ATTACHMENT_SIGNING_KEY);
    const params = new URL(otherSigned, "https://x.test").searchParams;
    const resReused = await app.request(
      `/api/attachments/${key}?exp=${params.get("exp")}&sig=${params.get("sig")}`,
    );
    expect(resReused.status).toBe(401);
  });

  it("GET /api/attachments/:key validates key format and returns 404 for missing items", async () => {
    const { app, token } = await createAttachmentsTestApp();

    const invalidKeyRes = await app.request("/api/attachments/..%2Fsecret.png", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(invalidKeyRes.status).toBe(400);

    const upperExtensionRes = await app.request(
      "/api/attachments/11111111-1111-1111-1111-111111111111.PNG",
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(upperExtensionRes.status).toBe(400);

    const missingRes = await app.request(
      "/api/attachments/11111111-1111-1111-1111-111111111111.png",
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(missingRes.status).toBe(404);
  });

  it("GET /api/attachments/:key returns 500 when storage is unavailable or get throws", async () => {
    const key = "11111111-1111-1111-1111-111111111111.png";

    const { app: appWithoutStorage, token } = await createAttachmentsTestApp({
      withoutStorage: true,
    });
    const resNoStorage = await appWithoutStorage.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(resNoStorage.status).toBe(500);

    const failingStorage: StoragePort = {
      put: vi.fn(),
      get: vi.fn().mockRejectedValue(new Error("R2 connection timeout")),
      delete: vi.fn(),
    };
    const { app: appFailing } = await createAttachmentsTestApp({
      storageOverride: failingStorage,
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const resFailing = await appFailing.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(resFailing.status).toBe(500);
    expect(consoleError).toHaveBeenCalledWith(
      expect.any(String),
      { key },
      expect.objectContaining({ message: "R2 connection timeout" }),
    );
    consoleError.mockRestore();
  });

  it("GET /api/attachments/:key returns 304 on If-None-Match match (including weak tag and multiple tags)", async () => {
    const { app, token, memoryStorage } = await createAttachmentsTestApp();

    const key = "00000000-0000-0000-0000-000000000002.png";
    await memoryStorage.put(key, new TextEncoder().encode("cached-image"), "image/png");

    const initialRes = await app.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(initialRes.status).toBe(200);
    const etag = initialRes.headers.get("ETag");
    expect(etag).toBeTruthy();
    if (!etag) throw new Error("ETag missing");

    const resMatch = await app.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}`, "If-None-Match": etag },
    });
    expect(resMatch.status).toBe(304);

    const resWeak = await app.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}`, "If-None-Match": `W/${etag}` },
    });
    expect(resWeak.status).toBe(304);

    const resMultiple = await app.request(`/api/attachments/${key}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "If-None-Match": `"other-etag", ${etag}`,
      },
    });
    expect(resMultiple.status).toBe(304);

    const resWildcard = await app.request(`/api/attachments/${key}`, {
      headers: { Authorization: `Bearer ${token}`, "If-None-Match": "*" },
    });
    expect(resWildcard.status).toBe(304);

    const resMismatch = await app.request(`/api/attachments/${key}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "If-None-Match": '"different-etag"',
      },
    });
    expect(resMismatch.status).toBe(200);
    expect(await resMismatch.text()).toBe("cached-image");
  });
});

describe("isEtagMatch helper", () => {
  it("handles basic, weak, wildcard, and comma-separated comparisons correctly", () => {
    expect(isEtagMatch('"abc"', '"abc"')).toBe(true);
    expect(isEtagMatch('W/"abc"', '"abc"')).toBe(true);
    expect(isEtagMatch('"abc"', 'W/"abc"')).toBe(true);
    expect(isEtagMatch("*", '"abc"')).toBe(true);
    expect(isEtagMatch('"foo", "abc", "bar"', '"abc"')).toBe(true);
    expect(isEtagMatch('"xyz"', '"abc"')).toBe(false);
    expect(isEtagMatch(undefined, '"abc"')).toBe(false);
    expect(isEtagMatch('"abc"', undefined)).toBe(false);
  });
});
