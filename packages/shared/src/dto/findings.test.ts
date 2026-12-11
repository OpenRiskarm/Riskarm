import { describe, expect, it } from "vitest";
import { findingLocationInputSchema, findingLocationsInputSchema } from "./findings";

describe("findingLocationInputSchema", () => {
  it("他の利用者のデータの発生箇所にはロールが必要", () => {
    expect(findingLocationInputSchema.safeParse({ endpointId: 1, target: "OTHER" }).success).toBe(
      false,
    );
    expect(
      findingLocationInputSchema.safeParse({ endpointId: 1, roleId: 2, target: "OTHER" }).success,
    ).toBe(true);
  });
});

describe("findingLocationsInputSchema", () => {
  it("対象だけが違う発生箇所は重複として扱わない", () => {
    const own = { endpointId: 1, roleId: 2 };
    expect(findingLocationsInputSchema.safeParse([own, { ...own, target: "OTHER" }]).success).toBe(
      true,
    );
    expect(findingLocationsInputSchema.safeParse([own, { ...own, target: "OWN" }]).success).toBe(
      false,
    );
  });
});
