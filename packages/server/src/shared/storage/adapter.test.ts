import { describe, expect, it, vi } from "vitest";
import { MemoryStorageAdapter, R2StorageAdapter } from "./adapter";

describe("R2StorageAdapter", () => {
  it("put calls bucket.put with Uint8Array data", async () => {
    const mockPut = vi.fn().mockResolvedValue(null);
    const mockBucket = {
      put: mockPut,
      get: vi.fn(),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    const data = new Uint8Array([1, 2, 3]);
    const result = await adapter.put("test-key.png", data, "image/png");

    expect(result).toBe("test-key.png");
    expect(mockPut).toHaveBeenCalledWith("test-key.png", data, {
      httpMetadata: { contentType: "image/png" },
    });
  });

  it("put calls bucket.put with ReadableStream data", async () => {
    const mockPut = vi.fn().mockResolvedValue(null);
    const mockBucket = {
      put: mockPut,
      get: vi.fn(),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    const stream = new ReadableStream();
    const result = await adapter.put("stream-key.png", stream, "image/png");

    expect(result).toBe("stream-key.png");
    expect(mockPut).toHaveBeenCalledWith("stream-key.png", stream, {
      httpMetadata: { contentType: "image/png" },
    });
  });

  it("put propagates R2 bucket errors", async () => {
    const mockPut = vi.fn().mockRejectedValue(new Error("R2 put failure"));
    const mockBucket = {
      put: mockPut,
      get: vi.fn(),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    await expect(adapter.put("err.png", new Uint8Array([]), "image/png")).rejects.toThrow(
      "R2 put failure",
    );
  });

  it("get returns null when object is not found", async () => {
    const mockBucket = {
      put: vi.fn(),
      get: vi.fn().mockResolvedValue(null),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    const result = await adapter.get("not-found.png");

    expect(result).toBeNull();
  });

  it("get returns object with httpEtag when available", async () => {
    const mockBody = new ReadableStream();
    const mockObject = {
      body: mockBody,
      httpEtag: '"mock-http-etag"',
      etag: "mock-etag",
      size: 1234,
      httpMetadata: { contentType: "image/jpeg" },
    };
    const mockBucket = {
      put: vi.fn(),
      get: vi.fn().mockResolvedValue(mockObject),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    const result = await adapter.get("photo.jpg");

    expect(result).not.toBeNull();
    expect(result?.contentType).toBe("image/jpeg");
    expect(result?.etag).toBe('"mock-http-etag"');
    expect(result?.size).toBe(1234);
    expect(result?.data).toBe(mockBody);
  });

  it("get falls back to quoted etag when httpEtag is missing", async () => {
    const mockBody = new ReadableStream();
    const mockObject = {
      body: mockBody,
      etag: "raw-etag-hash",
      size: 567,
    };
    const mockBucket = {
      put: vi.fn(),
      get: vi.fn().mockResolvedValue(mockObject),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    const result = await adapter.get("file.bin");

    expect(result).not.toBeNull();
    expect(result?.contentType).toBe("application/octet-stream");
    expect(result?.etag).toBe('"raw-etag-hash"');
    expect(result?.size).toBe(567);
  });

  it("get returns undefined etag when both httpEtag and etag are missing", async () => {
    const mockBody = new ReadableStream();
    const mockObject = {
      body: mockBody,
      size: 100,
      httpMetadata: { contentType: "image/png" },
    };
    const mockBucket = {
      put: vi.fn(),
      get: vi.fn().mockResolvedValue(mockObject),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    const result = await adapter.get("no-etag.png");

    expect(result).not.toBeNull();
    expect(result?.etag).toBeUndefined();
  });

  it("put/get で customMetadata を往復させる", async () => {
    const mockPut = vi.fn().mockResolvedValue(null);
    const mockBucket = {
      put: mockPut,
      get: vi.fn().mockResolvedValue({
        body: new ReadableStream(),
        size: 1,
        httpMetadata: { contentType: "application/pdf" },
        customMetadata: { hash: "abc" },
      }),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    const data = new Uint8Array([1]);
    await adapter.put("r.pdf", data, "application/pdf", { hash: "abc" });

    expect(mockPut).toHaveBeenCalledWith("r.pdf", data, {
      httpMetadata: { contentType: "application/pdf" },
      customMetadata: { hash: "abc" },
    });
    expect((await adapter.get("r.pdf"))?.customMetadata).toEqual({ hash: "abc" });
  });

  it("get propagates R2 bucket errors", async () => {
    const mockBucket = {
      put: vi.fn(),
      get: vi.fn().mockRejectedValue(new Error("R2 get failure")),
    } as unknown as R2Bucket;

    const adapter = new R2StorageAdapter(mockBucket);
    await expect(adapter.get("err.png")).rejects.toThrow("R2 get failure");
  });
});

describe("MemoryStorageAdapter", () => {
  it("stores and retrieves ArrayBuffer with generated ETag", async () => {
    const adapter = new MemoryStorageAdapter();
    const buffer = new Uint8Array([10, 20, 30]).buffer;

    await adapter.put("sample.png", buffer, "image/png");
    const result = await adapter.get("sample.png");

    expect(result).not.toBeNull();
    expect(result?.contentType).toBe("image/png");
    expect(result?.etag).toMatch(/^"[a-f0-9-]+"/);
    expect(result?.size).toBe(3);
  });

  it("stores and retrieves ReadableStream with generated ETag", async () => {
    const adapter = new MemoryStorageAdapter();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([40, 50]));
        controller.close();
      },
    });

    await adapter.put("stream.jpg", stream, "image/jpeg");
    const result = await adapter.get("stream.jpg");

    expect(result).not.toBeNull();
    expect(result?.contentType).toBe("image/jpeg");
    expect(result?.etag).toMatch(/^"[a-f0-9-]+"/);
    expect(result?.size).toBe(2);
  });

  it("customMetadata を保持する", async () => {
    const adapter = new MemoryStorageAdapter();
    await adapter.put("r.pdf", new Uint8Array([1]), "application/pdf", { hash: "abc" });
    expect((await adapter.get("r.pdf"))?.customMetadata).toEqual({ hash: "abc" });
  });

  it("returns null for non-existent key", async () => {
    const adapter = new MemoryStorageAdapter();
    const result = await adapter.get("missing.png");
    expect(result).toBeNull();
  });
});
