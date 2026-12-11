import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../app";
import type { StoragePort } from "./port";

/** ストレージ（R2）を取得する。バインディングが無い環境では 500 にする（app の onError が `{ error }` で返す） */
export function requireStorage(c: Context<AppEnv>): StoragePort {
  const storage = c.get("storage");
  if (!storage) {
    console.error("[storage] BUCKET のバインディングが無いため、ストレージを利用できません");
    throw new HTTPException(500, { message: "ストレージを利用できません" });
  }
  return storage;
}
