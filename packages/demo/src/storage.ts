import type { StoragePort, StoredObject } from "../../server/src/shared/storage/port";
import type { KeyValueStore } from "./key-value";

const KEY_PREFIX = "object:";

/** 添付と scan-run のファイルを、DB と同じキー値ストアに保存する */
export class KeyValueStorageAdapter implements StoragePort {
  constructor(private readonly kv: KeyValueStore) {}

  async put(
    key: string,
    data: ArrayBuffer | Uint8Array | ReadableStream,
    contentType: string,
    customMetadata?: Record<string, string>,
  ): Promise<string> {
    // IndexedDB はストリームを保存できないので、読み終えてから保存する
    const buffer = await new Response(data).arrayBuffer();
    const object: StoredObject = {
      data: buffer,
      contentType,
      etag: `"${crypto.randomUUID()}"`,
      size: buffer.byteLength,
      customMetadata,
    };
    await this.kv.set(KEY_PREFIX + key, object);
    return key;
  }

  async get(key: string): Promise<StoredObject | null> {
    return (await this.kv.get<StoredObject>(KEY_PREFIX + key)) ?? null;
  }

  async delete(keys: string | readonly string[]): Promise<void> {
    await this.kv.delMany((typeof keys === "string" ? [keys] : keys).map((k) => KEY_PREFIX + k));
  }
}
