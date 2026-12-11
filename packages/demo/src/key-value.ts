import { clear, createStore, delMany, get, set } from "idb-keyval";

/** デモのデータ（DB、secret、ファイル）の保存先。Service Worker では IndexedDB、テストではメモリを使う */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delMany(keys: string[]): Promise<void>;
  clear(): Promise<void>;
}

export function indexedDbStore(): KeyValueStore {
  const store = createStore("riskarm-demo", "data");
  return {
    get: (key) => get(key, store),
    set: (key, value) => set(key, value, store),
    delMany: (keys) => delMany(keys, store),
    clear: () => clear(store),
  };
}
