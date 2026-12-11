import { scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { deserialize, serialize } from "@phc/format";
import { API_TOKEN_PREFIX } from "@riskarm/shared";

/**
 * パスワードは scrypt (node:crypto) + PHC 文字列 (@phc/format) で保存する。
 * Workers の node:crypto は argon2 に対応していない。
 * scrypt のメモリ消費は 128 * N * r バイトで、OWASP の第一推奨 N=2^17, r=8 は
 * アイソレート上限の 128MiB に達するため N=2^14 (16MiB) にする。
 * p を上げて補う構成は、存在しないユーザーでも DUMMY_HASH で導出する login で
 * 未認証の CPU 増幅攻撃に使えるため p=1 にする。
 */
export const SCRYPT_PARAMS = {
  ln: 14, // log2(N) → N = 16384
  r: 8,
  p: 1,
  keylen: 32,
  saltlen: 16,
  /** 128 * N * r = 16MiB。余裕を見て 32MiB を上限とする */
  maxmem: 32 * 1024 * 1024,
} as const;

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

function derive(password: string, salt: Buffer, ln: number, r: number, p: number): Promise<Buffer> {
  return scrypt(Buffer.from(password, "utf8"), salt, SCRYPT_PARAMS.keylen, {
    N: 2 ** ln,
    r,
    p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = Buffer.from(crypto.getRandomValues(new Uint8Array(SCRYPT_PARAMS.saltlen)));
  const hash = await derive(password, salt, SCRYPT_PARAMS.ln, SCRYPT_PARAMS.r, SCRYPT_PARAMS.p);

  return serialize({
    id: "scrypt",
    params: { ln: SCRYPT_PARAMS.ln, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p },
    salt,
    hash,
  });
}

/** 保存値が壊れていても例外を投げず false を返す（ログインを 500 にしない） */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  let ln: number;
  let r: number;
  let p: number;
  let salt: Buffer;
  let expected: Buffer;

  try {
    const parsed = deserialize(storedHash);
    if (parsed.id !== "scrypt" || !parsed.salt || !parsed.hash) {
      return false;
    }

    ln = Number(parsed.params?.ln);
    r = Number(parsed.params?.r);
    p = Number(parsed.params?.p);
    salt = Buffer.from(parsed.salt);
    expected = Buffer.from(parsed.hash);
  } catch {
    return false;
  }

  if (![ln, r, p].every((v) => Number.isInteger(v) && v > 0)) {
    return false;
  }

  // 保存値が改ざんされても過大なメモリ確保でアイソレートを停止させない
  if (128 * 2 ** ln * r > SCRYPT_PARAMS.maxmem) {
    return false;
  }

  let derived: Buffer;
  try {
    derived = await derive(password, salt, ln, r, p);
  } catch {
    return false;
  }

  if (derived.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(derived, expected);
}

/**
 * ユーザーが存在しない場合も同じコストで検証し、応答時間からユーザーの存在を推測させないためのダミー値。
 * 現行の形式と一致しないと verifyPassword が即 false を返して対策が無効になるため、crypto.test.ts で形式を検証している。
 */
export const DUMMY_HASH =
  "$scrypt$ln=14,r=8,p=1$ZtbWhLUsjrGzG05mRphmzg$PdlG5j5K1EFRIwbONPwgsy6Pv2NlsLELpFw8dZa08Ds";

/** 個人用 API トークン。32 バイトの乱数なので総当たりは現実的でなく、保存は SHA-256 だけで足りる */
export function generateApiToken(): string {
  return `${API_TOKEN_PREFIX}${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")}`;
}

export async function hashApiToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Buffer.from(digest).toString("hex");
}
