import { describe, expect, it } from "vitest";
import { authzCellKey, authzRows, displayedCellKey, isAuthzMismatch } from "./authz";

describe("isAuthzMismatch", () => {
  it("期待を設定済みで結果を確認済みのときだけ、両者の違いを不一致とする", () => {
    expect(isAuthzMismatch({ expected: "DENY", actual: "ALLOW" })).toBe(true);
    expect(isAuthzMismatch({ expected: "ALLOW", actual: "DENY" })).toBe(true);
    expect(isAuthzMismatch({ expected: "ALLOW", actual: "ALLOW" })).toBe(false);
    expect(isAuthzMismatch({ expected: null, actual: "ALLOW" })).toBe(false);
    expect(isAuthzMismatch({ expected: "DENY", actual: "UNVERIFIED" })).toBe(false);
    expect(isAuthzMismatch(undefined)).toBe(false);
  });
});

describe("authzRows", () => {
  it("分割したエンドポイントだけを自分のデータと他の利用者のデータの行に分ける", () => {
    const endpoints = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(authzRows(endpoints, [2])).toEqual([
      { endpoint: { id: 1 }, target: "OWN", split: false },
      { endpoint: { id: 2 }, target: "OWN", split: true },
      { endpoint: { id: 2 }, target: "OTHER", split: true },
      { endpoint: { id: 3 }, target: "OWN", split: false },
    ]);
  });
});

describe("authzCellKey", () => {
  it("対象が違うセルを区別する", () => {
    expect(authzCellKey({ endpointId: 1, roleId: 2, target: "OWN" })).not.toBe(
      authzCellKey({ endpointId: 1, roleId: 2, target: "OTHER" }),
    );
  });
});

describe("displayedCellKey", () => {
  it("分割していないエンドポイントの他の利用者のデータは自分のデータにする", () => {
    const other = { endpointId: 1, roleId: 2, target: "OTHER" as const };
    expect(displayedCellKey(other, [1])).toEqual(other);
    expect(displayedCellKey(other, [])).toEqual({ ...other, target: "OWN" });
  });
});
