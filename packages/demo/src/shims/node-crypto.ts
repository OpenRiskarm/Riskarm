// ブラウザに node:crypto がないので、サーバーが使う関数だけを用意する
import { scryptAsync } from "@noble/hashes/scrypt.js";

type ScryptOptions = { N: number; r: number; p: number; maxmem?: number };

export function scrypt(
  password: Uint8Array,
  salt: Uint8Array,
  keylen: number,
  options: ScryptOptions,
  callback: (error: Error | null, derivedKey?: Buffer) => void,
): void {
  scryptAsync(password, salt, { ...options, dkLen: keylen }).then(
    // @phc/format は Buffer.isBuffer で確かめるので Buffer にする
    (key) => callback(null, Buffer.from(key)),
    (error: unknown) => callback(error instanceof Error ? error : new Error(String(error))),
  );
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    throw new RangeError("Input buffers must have the same byte length");
  }
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
