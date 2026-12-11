import type { StoragePort, StoredObject } from "./port";

export class R2StorageAdapter implements StoragePort {
  constructor(private bucket: R2Bucket) {}

  async put(
    key: string,
    data: ArrayBuffer | Uint8Array | ReadableStream,
    contentType: string,
    customMetadata?: Record<string, string>,
  ): Promise<string> {
    await this.bucket.put(key, data, {
      httpMetadata: { contentType },
      ...(customMetadata && { customMetadata }),
    });
    return key;
  }

  async get(key: string): Promise<StoredObject | null> {
    const object = await this.bucket.get(key);
    if (!object) {
      return null;
    }

    const etag = object.httpEtag ?? (object.etag ? `"${object.etag}"` : undefined);

    return {
      data: object.body,
      contentType: object.httpMetadata?.contentType || "application/octet-stream",
      etag,
      size: object.size,
      customMetadata: object.customMetadata,
    };
  }

  async delete(keys: string | readonly string[]): Promise<void> {
    await this.bucket.delete(typeof keys === "string" ? keys : [...keys]);
  }
}

export class MemoryStorageAdapter implements StoragePort {
  private storage = new Map<
    string,
    {
      data: ArrayBuffer | Uint8Array;
      contentType: string;
      etag: string;
      customMetadata?: Record<string, string>;
    }
  >();

  async put(
    key: string,
    data: ArrayBuffer | Uint8Array | ReadableStream,
    contentType: string,
    customMetadata?: Record<string, string>,
  ): Promise<string> {
    let buffer: ArrayBuffer | Uint8Array;
    if (data instanceof ReadableStream) {
      const response = new Response(data);
      buffer = await response.arrayBuffer();
    } else {
      buffer = data;
    }

    const etag = `"${crypto.randomUUID()}"`;
    this.storage.set(key, { data: buffer, contentType, etag, customMetadata });
    return key;
  }

  async get(key: string): Promise<StoredObject | null> {
    const item = this.storage.get(key);
    if (!item) {
      return null;
    }

    return {
      data: item.data,
      contentType: item.contentType,
      etag: item.etag,
      size:
        item.data instanceof Uint8Array
          ? item.data.byteLength
          : (item.data as ArrayBuffer).byteLength,
      customMetadata: item.customMetadata,
    };
  }

  async delete(keys: string | readonly string[]): Promise<void> {
    for (const key of typeof keys === "string" ? [keys] : keys) this.storage.delete(key);
  }
}
