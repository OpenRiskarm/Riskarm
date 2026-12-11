import { Buffer as NodeBuffer } from "node:buffer";
import { afterAll, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../../../server/src/lib/crypto";
import { scrypt, timingSafeEqual } from "./node-crypto";

// biome-ignore lint/style/useNodejsImportProtocol: この project では node:crypto を shim に置き換えているので、比べる先の Node の実装は別の名前で読む
const nodeCrypto = await import("crypto");

describe("node-crypto の shim", () => {
  it("scrypt は Node の scrypt と同じ鍵を返す", async () => {
    const salt = new Uint8Array(16).fill(7);
    const options = { N: 2 ** 10, r: 8, p: 1 };
    const key = await new Promise<Buffer>((resolve, reject) =>
      scrypt(new TextEncoder().encode("password"), salt, 32, options, (error, derived) =>
        error || !derived ? reject(error) : resolve(derived),
      ),
    );
    expect(NodeBuffer.from(key).toString("hex")).toBe(
      NodeBuffer.from(nodeCrypto.scryptSync("password", salt, 32, options)).toString("hex"),
    );
  });

  it("サーバーの hashPassword の結果を verifyPassword で検証できる", async () => {
    // サーバーのコードが shim を使っていること
    expect(await import("node:crypto")).not.toHaveProperty("scryptSync");
    const hash = await hashPassword("Password123!");
    expect(await verifyPassword("Password123!", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("timingSafeEqual は長さが違えば例外を投げる", () => {
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(() => timingSafeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toThrow(RangeError);
  });
});

describe("buffer-global", () => {
  const global = globalThis as unknown as { Buffer: typeof NodeBuffer };
  const original = global.Buffer;
  afterAll(() => {
    global.Buffer = original;
  });

  it("Buffer の base64url は Node の Buffer と同じ文字列を返す", async () => {
    await import("./buffer-global");
    expect(global.Buffer).not.toBe(original);
    const bytes = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 251) % 256);
    expect(global.Buffer.from(bytes).toString("base64url")).toBe(
      NodeBuffer.from(bytes).toString("base64url"),
    );
    expect(global.Buffer.from(bytes).toString("hex")).toBe(NodeBuffer.from(bytes).toString("hex"));
  });
});
