import type { CredentialResponse } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { credentialRoleOptions, filterCredentials, NO_ROLE } from "./credential-filters";

const credential = (
  id: number,
  overrides: Partial<CredentialResponse> = {},
): CredentialResponse => ({
  id,
  domainId: 1,
  username: `user${id}`,
  password: "pass",
  note: "",
  role: null,
  users: [],
  updatedAt: "2026-10-01T00:00:00.000Z",
  ...overrides,
});

const admin = { id: 1, name: "管理者", deleted: false };
const viewer = { id: 2, name: "閲覧者", deleted: true };
// 一覧の先頭のアカウントのロールが id の大きい閲覧者でも、選択肢は id の順に並ぶ
const credentials = [
  credential(1, { username: "carol", role: viewer }),
  credential(2, { username: "Alice", role: admin, users: [{ id: 5, username: "bob" }] }),
  credential(3, { username: "dave", users: [{ id: 6, username: "Bobby" }] }),
];
const none = { role: "", username: "", user: "", userId: "" };
const ids = (filters: Partial<typeof none>) =>
  filterCredentials(credentials, { ...none, ...filters }).map((c) => c.id);

describe("filterCredentials", () => {
  it("条件が無ければすべてを返し、条件はすべて満たすものだけを返す", () => {
    expect(ids({})).toEqual([1, 2, 3]);
    expect(ids({ role: "1", username: "ali" })).toEqual([2]);
    expect(ids({ role: "1", username: "carol" })).toEqual([]);
  });

  it("ロールは id で、ロールなしは NO_ROLE で検索する", () => {
    expect(ids({ role: "2" })).toEqual([1]);
    expect(ids({ role: NO_ROLE })).toEqual([3]);
  });

  it("ユーザー名と使用者の名前は大文字・小文字を区別しない部分一致で、使用者は id でも検索する", () => {
    expect(ids({ username: "ALI" })).toEqual([2]);
    expect(ids({ user: "bob" })).toEqual([2, 3]);
    expect(ids({ userId: "6" })).toEqual([3]);
  });
});

describe("credentialRoleOptions", () => {
  it("付いているロールを作成の順に並べ、削除済みを示し、ロールなしがあれば先頭に置く", () => {
    expect(credentialRoleOptions(credentials)).toEqual([
      { value: NO_ROLE, label: "なし" },
      { value: "1", label: "管理者" },
      { value: "2", label: "閲覧者（削除済み）" },
    ]);
    expect(credentialRoleOptions(credentials.slice(1, 2))).toEqual([
      { value: "1", label: "管理者" },
    ]);
  });
});
