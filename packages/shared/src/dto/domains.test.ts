import { describe, expect, it } from "vitest";
import { domainImportRowSchema, domainKeys } from "./domains";

describe("domainImportRowSchema", () => {
  it("スキームの無い URL を補って正規化し、検証済みの値を再び通しても変わらない", () => {
    const first = domainImportRowSchema.parse({
      name: " example ",
      url: "example.com:8080/app",
      startDate: "2026-09-01",
      endDate: "2026-09-02",
    });
    expect(first).toMatchObject({ name: "example", url: "https://example.com:8080/app" });
    expect(domainImportRowSchema.parse(first)).toEqual(first);
  });

  it.each([["javascript:alert(1)"], ["http://"]])("http(s) にならない URL %s は不正", (url) => {
    expect(domainImportRowSchema.safeParse({ name: "a", url }).success).toBe(false);
  });

  it("欠けた日付を今日で埋めてから期間の順序を検証し、エラーは終了日に付ける", () => {
    const result = domainImportRowSchema.safeParse({ name: "a", startDate: "2099-01-01" });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ["endDate"],
        message: "開始日は終了日以前である必要があります",
      }),
    ]);
  });
});

describe("domainKeys", () => {
  it("名前は大文字小文字を区別せず、URL は正規化して比べ、空の URL はキーにしない", () => {
    expect(domainKeys({ name: " Example ", url: "https://EXAMPLE.com" })).toEqual([
      "name:example",
      "url:https://example.com/",
    ]);
    expect(domainKeys({ name: "a", url: "" })).toEqual(["name:a"]);
  });
});
