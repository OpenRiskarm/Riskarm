import { describe, expect, it } from "vitest";
import {
  ALLOWED_MIME_TYPES,
  formatFileSize,
  MAX_FILE_SIZE,
  stripAttachmentSignatures,
  validateAttachmentFile,
} from "./attachments";

describe("attachments", () => {
  it("許可 MIME は画像 5 種", () => {
    expect(ALLOWED_MIME_TYPES).toEqual([
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
      "image/svg+xml",
    ]);
  });

  it("formatFileSize は KB に切り上げ、1024 KB 以上になる大きさは小数1桁の MB で表す", () => {
    expect(formatFileSize(0)).toBe("0 KB");
    expect(formatFileSize(1)).toBe("1 KB");
    expect(formatFileSize(1023 * 1024)).toBe("1,023 KB");
    expect(formatFileSize(1024 * 1024 - 1)).toBe("1 MB");
    expect(formatFileSize(MAX_FILE_SIZE)).toBe("10 MB");
    expect(formatFileSize(MAX_FILE_SIZE + 512 * 1024)).toBe("10.5 MB");
  });

  it("validateAttachmentFile は種類・空・サイズ超過の理由を返す", () => {
    expect(validateAttachmentFile({ type: "image/png", size: 1 })).toBeNull();
    expect(validateAttachmentFile({ type: "IMAGE/PNG", size: 1 })).toBeNull();
    expect(validateAttachmentFile({ type: "text/plain", size: 1 })).toMatch(/対応していない/);
    expect(validateAttachmentFile({ type: "image/png", size: 0 })).toMatch(/空/);
    expect(validateAttachmentFile({ type: "image/png", size: MAX_FILE_SIZE + 1 })).toMatch(/10 MB/);
  });
});

describe("stripAttachmentSignatures", () => {
  const KEY = "0192f3a4-5b6c-4d7e-8f90-123456789abc.png";
  /** HMAC-SHA256 を base64url にした長さ（43文字）の署名 */
  const SIG = "AAAA_bbbb-cccc".padEnd(43, "x");

  it("素のURLはそのまま維持する", () => {
    const text = `![図1](/api/attachments/${KEY})`;
    expect(stripAttachmentSignatures(text)).toBe(text);
  });

  it("ベタ書きURLの後ろに続く本文を巻き込まない（日本語は分かち書きされない）", () => {
    const text = `詳細は /api/attachments/${KEY}?exp=1&sig=${SIG}。次の手順を参照`;
    expect(stripAttachmentSignatures(text)).toBe(`詳細は /api/attachments/${KEY}。次の手順を参照`);
  });

  it("署名以外のクエリは残す（診断対象URLの取り違えを防ぐ）", () => {
    const text = `/api/attachments/${KEY}?foo=1`;
    expect(stripAttachmentSignatures(text)).toBe(text);
  });

  it("クエリの順序が入れ替わっていても取り除く", () => {
    const text = `![図1](/api/attachments/${KEY}?sig=${SIG}&exp=9999999999)`;
    expect(stripAttachmentSignatures(text)).toBe(`![図1](/api/attachments/${KEY})`);
  });

  it("署名の直後に続く英数字・記号の本文を巻き込まない", () => {
    const text = `/api/attachments/${KEY}?exp=1&sig=${SIG}-reference_v2 end`;
    expect(stripAttachmentSignatures(text)).toBe(`/api/attachments/${KEY}-reference_v2 end`);
  });

  it("Markdown のタイトル付きリンクを巻き込まない", () => {
    const text = `![図1](/api/attachments/${KEY}?exp=1&sig=${SIG} "図の説明")`;
    expect(stripAttachmentSignatures(text)).toBe(`![図1](/api/attachments/${KEY} "図の説明")`);
  });

  it("空文字・未定義を安全に扱う", () => {
    expect(stripAttachmentSignatures("")).toBe("");
    expect(stripAttachmentSignatures(undefined)).toBe(undefined);
  });
});
