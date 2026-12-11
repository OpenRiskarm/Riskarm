import { stripAttachmentSignatures } from "@riskarm/shared";
import { describe, expect, it, vi } from "vitest";
import {
  ATTACHMENT_URL_TTL_SECONDS,
  signAttachmentKey,
  signAttachmentUrlsInText,
  verifyAttachmentSignature,
} from "./attachment-signing";

const SECRET = "test-attachment-signing-key-12345678";
const KEY = "0192f3a4-5b6c-4d7e-8f90-123456789abc.png";

describe("signAttachmentKey / verifyAttachmentSignature", () => {
  it("署名したURLが検証を通る", async () => {
    const url = await signAttachmentKey(KEY, SECRET);
    const params = new URL(url, "https://example.test").searchParams;

    expect(url.startsWith(`/api/attachments/${KEY}?`)).toBe(true);
    expect(
      await verifyAttachmentSignature(
        KEY,
        params.get("exp") as string,
        params.get("sig") as string,
        SECRET,
      ),
    ).toBe(true);
  });

  it("有効期限を過ぎた署名は拒否する", async () => {
    const past = Math.floor(Date.now() / 1000) - 1;
    const url = await signAttachmentKey(KEY, SECRET, past);
    const params = new URL(url, "https://example.test").searchParams;

    expect(
      await verifyAttachmentSignature(
        KEY,
        params.get("exp") as string,
        params.get("sig") as string,
        SECRET,
      ),
    ).toBe(false);
  });

  it("別のキーの署名を流用できない", async () => {
    const other = "0192f3a4-5b6c-4d7e-8f90-ffffffffffff.png";
    const url = await signAttachmentKey(other, SECRET);
    const params = new URL(url, "https://example.test").searchParams;

    expect(
      await verifyAttachmentSignature(
        KEY,
        params.get("exp") as string,
        params.get("sig") as string,
        SECRET,
      ),
    ).toBe(false);
  });

  it("別の鍵で作られた署名を拒否する", async () => {
    const url = await signAttachmentKey(KEY, "another-secret-key-000000000000000");
    const params = new URL(url, "https://example.test").searchParams;

    expect(
      await verifyAttachmentSignature(
        KEY,
        params.get("exp") as string,
        params.get("sig") as string,
        SECRET,
      ),
    ).toBe(false);
  });

  it("exp や sig が欠落・不正でも例外を投げずに false を返す", async () => {
    for (const [exp, sig] of [
      [null, null],
      ["not-a-number", "abc"],
      ["9999999999", ""],
      ["9999999999", "zz!!"],
    ] as [string | null, string | null][]) {
      expect(await verifyAttachmentSignature(KEY, exp, sig, SECRET)).toBe(false);
    }
  });

  it("大文字の拡張子のキーは、正しい署名でも拒否する（アップロードは小文字の拡張子でキーを作る）", async () => {
    const upperKey = KEY.replace(".png", ".PNG");
    const params = new URL(await signAttachmentKey(upperKey, SECRET), "https://example.test")
      .searchParams;
    expect(
      await verifyAttachmentSignature(upperKey, params.get("exp"), params.get("sig"), SECRET),
    ).toBe(false);
  });

  it("既定の有効期限は短時間である", () => {
    expect(ATTACHMENT_URL_TTL_SECONDS).toBeGreaterThan(0);
    expect(ATTACHMENT_URL_TTL_SECONDS).toBeLessThanOrEqual(60 * 60);
  });
});

describe("signAttachmentUrlsInText", () => {
  it("本文中の添付URLだけを署名付きに書き換える", async () => {
    const text = `![図1](/api/attachments/${KEY}) と ![外部](https://example.com/a.png)`;
    const signed = await signAttachmentUrlsInText(text, SECRET);

    expect(signed).toContain(`/api/attachments/${KEY}?exp=`);
    expect(signed).toContain("https://example.com/a.png");
    expect(signed).not.toContain(`](/api/attachments/${KEY})`);
  });

  it("添付URLを含まない本文をそのまま返す", async () => {
    const text = "ただの説明文です";
    expect(await signAttachmentUrlsInText(text, SECRET)).toBe(text);
  });

  it("空文字・未定義を安全に扱う", async () => {
    expect(await signAttachmentUrlsInText("", SECRET)).toBe("");
    expect(await signAttachmentUrlsInText(undefined, SECRET)).toBe(undefined);
  });

  it("同じキーが複数回出現してもすべて署名される", async () => {
    const text = `A:/api/attachments/${KEY} B:/api/attachments/${KEY}`;
    const signed = await signAttachmentUrlsInText(text, SECRET);
    expect(signed?.match(/exp=/g)).toHaveLength(2);
  });

  it("署名鍵が未設定なら本文を書き換えずそのまま返す（保存済みデータを壊さない）", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const text = `![図1](/api/attachments/${KEY})`;

    expect(await signAttachmentUrlsInText(text, undefined)).toBe(text);
    expect(errorSpy).toHaveBeenCalled();

    errorSpy.mockRestore();
  });
});

describe("stripAttachmentSignatures", () => {
  it("署名パラメータを取り除いて素のURLに戻す", async () => {
    const signed = await signAttachmentKey(KEY, SECRET);
    const text = `![図1](${signed})`;

    expect(stripAttachmentSignatures(text)).toBe(`![図1](/api/attachments/${KEY})`);
  });

  it("署名付きURLが保存されるのを防ぐ（往復しても素のURLに戻る）", async () => {
    const original = `![図1](/api/attachments/${KEY})`;
    const signed = (await signAttachmentUrlsInText(original, SECRET)) as string;

    expect(signed).not.toBe(original);
    expect(stripAttachmentSignatures(signed)).toBe(original);
  });
});
