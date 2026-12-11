import { describe, expect, it } from "vitest";
import { matchesDomainAttributes } from "./attributes";

describe("matchesDomainAttributes", () => {
  it.each([
    { item: [], domain: [], expected: true },
    { item: [], domain: [1], expected: true },
    { item: [1], domain: [], expected: false },
    { item: [1, 2], domain: [2, 3], expected: true },
    { item: [1], domain: [2], expected: false },
  ])("項目 $item・ドメイン $domain は $expected", ({ item, domain, expected }) => {
    expect(matchesDomainAttributes(item, domain)).toBe(expected);
  });
});
