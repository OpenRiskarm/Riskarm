export interface StoredObject {
  data: ReadableStream | ArrayBuffer | Uint8Array;
  contentType: string;
  etag?: string;
  size?: number;
  customMetadata?: Record<string, string>;
}

export interface StoragePort {
  put(
    key: string,
    data: ArrayBuffer | Uint8Array | ReadableStream,
    contentType: string,
    customMetadata?: Record<string, string>,
  ): Promise<string>;

  get(key: string): Promise<StoredObject | null>;

  /** 存在しないキーでも成功する。配列は 1 回の要求でまとめて削除する（R2 は 1000 件まで） */
  delete(keys: string | readonly string[]): Promise<void>;
}
