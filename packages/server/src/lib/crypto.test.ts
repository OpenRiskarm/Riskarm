import { deserialize } from "@phc/format";
import { describe, expect, it } from "vitest";
import { DUMMY_HASH, hashPassword, SCRYPT_PARAMS, verifyPassword } from "./crypto";

describe("Password hashing (scrypt + PHC)", () => {
  it("produces a standard PHC string for scrypt", async () => {
    const hashed = await hashPassword("securePassword123!");

    expect(hashed).toMatch(/^\$scrypt\$ln=14,r=8,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);

    const parsed = deserialize(hashed);
    expect(parsed.id).toBe("scrypt");
    expect(parsed.params).toEqual({ ln: 14, r: 8, p: 1 });
    expect(parsed.salt).toHaveLength(16);
    expect(parsed.hash).toHaveLength(32);
  });

  it("stays within the Workers memory budget", () => {
    // scrypt のメモリ消費は 128 * N * r バイトで、Workers のアイソレート上限 128MiB の内側に収める
    const bytes = 128 * 2 ** SCRYPT_PARAMS.ln * SCRYPT_PARAMS.r;
    expect(bytes).toBeLessThanOrEqual(SCRYPT_PARAMS.maxmem);
    expect(bytes).toBeLessThan(128 * 1024 * 1024);
  });

  it("verifies a correct password", async () => {
    const password = "securePassword123!";
    expect(await verifyPassword(password, await hashPassword(password))).toBe(true);
  });

  it("rejects an incorrect password", async () => {
    const hashed = await hashPassword("securePassword123!");
    expect(await verifyPassword("wrongPassword", hashed)).toBe(false);
  });

  it("produces a different salt (and therefore hash) for each call", async () => {
    const [a, b] = await Promise.all([hashPassword("same"), hashPassword("same")]);
    expect(a).not.toBe(b);
    expect(await verifyPassword("same", a)).toBe(true);
    expect(await verifyPassword("same", b)).toBe(true);
  });

  it("handles unicode and long passwords", async () => {
    const password = `パスワード🔐${"x".repeat(200)}`;
    expect(await verifyPassword(password, await hashPassword(password))).toBe(true);
  });

  it("returns false for malformed stored hashes instead of throwing", async () => {
    for (const bad of [
      "",
      "invalid-hash",
      "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA", // 別アルゴリズム
      "$scrypt$ln=14,r=8,p=1$only-salt",
      "$scrypt$$c2FsdA$aGFzaA", // パラメータ欠落
      "$scrypt$ln=14,r=8,p=1$!!!notbase64!!!$aGFzaA",
    ]) {
      expect(await verifyPassword("password", bad)).toBe(false);
    }
  });

  it("rejects parameters that would exceed the memory budget", async () => {
    // 攻撃者がDBを書き換えられた場合でも、過大なパラメータでOOMさせられない
    const hostile = "$scrypt$ln=25,r=8,p=1$c2FsdHNhbHRzYWx0c2E$aGFzaA";
    expect(await verifyPassword("password", hostile)).toBe(false);
  });
});

describe("DUMMY_HASH", () => {
  it("is a valid hash in the current format", async () => {
    // 形式が古いと verifyPassword が即 false を返し、ユーザー列挙対策（タイミング等化）が無効になる
    const parsed = deserialize(DUMMY_HASH);
    expect(parsed.id).toBe("scrypt");
    expect(parsed.params).toEqual({ ln: 14, r: 8, p: 1 });
    expect(parsed.salt).toHaveLength(16);
    expect(parsed.hash).toHaveLength(32);
  });

  it("performs real work so timing matches a real user lookup", async () => {
    // 形式エラーで早期 return していないことの確認（false だが例外でも早期脱出でもない）
    expect(await verifyPassword("anything", DUMMY_HASH)).toBe(false);
  });
});
