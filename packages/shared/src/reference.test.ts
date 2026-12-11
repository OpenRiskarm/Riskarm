import { describe, expect, it, vi } from "vitest";
import {
  REFERENCE_TITLE_MAX,
  REFERENCE_URL_MAX,
  REFERENCES_MAX,
  referenceInputSchema,
  referencesInputSchema,
  storedReferencesSchema,
} from "./reference";

describe("referenceInputSchema", () => {
  // 発行元はユーザーが書く値なので、URL から推測しない
  it("旧形式の URL 文字列を title と url に展開し、発行元は付けない", () => {
    expect(referenceInputSchema.parse("https://owasp.org/Top10/")).toEqual({
      title: "https://owasp.org/Top10/",
      url: "https://owasp.org/Top10/",
    });
  });

  it("URL でない旧形式の文字列は title だけを持つ", () => {
    expect(referenceInputSchema.parse("社内規程 第3条")).toEqual({
      title: "社内規程 第3条",
      url: "",
    });
  });

  it("http(s) 以外の URL は拒否する", () => {
    expect(referenceInputSchema.safeParse({ title: "x", url: "javascript:alert(1)" }).success).toBe(
      false,
    );
  });
});

describe("storedReferencesSchema", () => {
  it("旧形式の文字列を構造化し、空の文字列は除く。構造化済みの値は保つ", () => {
    expect(
      storedReferencesSchema.parse([
        "https://owasp.org/Top10/",
        " ",
        { title: "RFC 6265", url: "https://www.rfc-editor.org/rfc/rfc6265", publisher: "IETF" },
      ]),
    ).toEqual([
      { title: "https://owasp.org/Top10/", url: "https://owasp.org/Top10/" },
      { title: "RFC 6265", url: "https://www.rfc-editor.org/rfc/rfc6265", publisher: "IETF" },
    ]);
  });

  it("旧データの読み込み結果は入力検証を通る（上限を超える旧データがあっても編集画面から保存できる）", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const longUrl = `https://example.com/${"a".repeat(600)}`;
    const tooLongUrl = `https://example.com/${"a".repeat(REFERENCE_URL_MAX)}`;
    const stored = storedReferencesSchema.parse([
      longUrl,
      "x".repeat(600),
      tooLongUrl,
      ...Array.from({ length: REFERENCES_MAX }, () => "https://owasp.org/"),
    ]);

    expect(referencesInputSchema.safeParse(stored).success).toBe(true);
    expect(stored[0]).toEqual({ title: longUrl.slice(0, REFERENCE_TITLE_MAX), url: longUrl });
    expect(stored[2]).toEqual({ title: tooLongUrl.slice(0, REFERENCE_TITLE_MAX), url: "" });
    expect(stored).toHaveLength(REFERENCES_MAX);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("旧形式の長い文字列はサロゲートペアの途中で切らない", () => {
    const text = `${"a".repeat(REFERENCE_TITLE_MAX - 1)}😀`;
    const [reference] = storedReferencesSchema.parse([text]);

    expect(reference.title).toBe("a".repeat(REFERENCE_TITLE_MAX - 1));
  });

  it("発行元の空文字は省く", () => {
    expect(storedReferencesSchema.parse([{ title: "a", url: "", publisher: "" }])).toEqual([
      { title: "a", url: "" },
    ]);
  });
});
