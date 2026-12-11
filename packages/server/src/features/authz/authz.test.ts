import { describe, expect, it, vi } from "vitest";
import {
  authzCells,
  authzSplitEndpoints,
  domainRoles,
  domains,
  endpoints,
  findingLocations,
  findings,
} from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { explainQueryPlan } from "../../test/test-db";
import { domains as domainsRouter } from "../domains";
import { authz as authzRouter } from "./index";

const DELETED_AT = "2026-01-01T00:00:00.000Z";

async function setup() {
  const { app, db, sqlite } = createTestApp({
    routes: { "/api/domains": domainsRouter, "/api/authz": authzRouter },
  });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domains).values([
    { id: 1, name: "対象" },
    { id: 2, name: "別ドメイン" },
    { id: 3, name: "削除済み", deleted: true, deletedAt: DELETED_AT },
  ]);
  await db.insert(endpoints).values([
    { id: 1, domainId: 1, method: "GET", path: "/admin" },
    { id: 2, domainId: 1, method: "POST", path: "/items" },
    { id: 3, domainId: 1, method: "GET", path: "/old", deleted: true, deletedAt: DELETED_AT },
    { id: 4, domainId: 2, method: "GET", path: "/" },
  ]);
  await db.insert(domainRoles).values([
    { id: 1, domainId: 1, name: "管理者", sortOrder: 0 },
    { id: 2, domainId: 1, name: "一般", sortOrder: 1 },
    { id: 3, domainId: 1, name: "旧ロール", sortOrder: 2, deleted: true, deletedAt: DELETED_AT },
    { id: 4, domainId: 2, name: "管理者", sortOrder: 0 },
  ]);
  await db.insert(authzCells).values([
    { endpointId: 1, roleId: 1, expected: "ALLOW", actual: "ALLOW" },
    { endpointId: 1, roleId: 2, expected: "DENY", actual: "ALLOW", note: "一般でも見える" },
    { endpointId: 3, roleId: 1, expected: "ALLOW" },
    { endpointId: 2, roleId: 3, expected: "DENY" },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { app, db, sqlite, member, admin, send };
}

describe("GET /api/domains/:domainId/authz", () => {
  it("有効なロールとエンドポイント、その組み合わせのセルだけを返す", async () => {
    const { app, member } = await setup();
    const res = await app.request("/api/domains/1/authz", { headers: member });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toEqual({
      roles: [
        { id: 1, name: "管理者", sortOrder: 0 },
        { id: 2, name: "一般", sortOrder: 1 },
      ],
      endpoints: [
        { id: 1, method: "GET", origin: "", path: "/admin" },
        { id: 2, method: "POST", origin: "", path: "/items" },
      ],
      cells: [
        { endpointId: 1, roleId: 1, target: "OWN", expected: "ALLOW", actual: "ALLOW", note: "" },
        {
          endpointId: 1,
          roleId: 2,
          target: "OWN",
          expected: "DENY",
          actual: "ALLOW",
          note: "一般でも見える",
        },
      ],
      splitEndpointIds: [],
      findings: [],
    });
  });

  it("有効なロールに紐づく、削除されていない Finding をセルごとに返す", async () => {
    const { app, db, member } = await setup();
    await db.insert(findings).values([
      { id: 10, domainId: 1, title: "一般で管理画面", status: "WIP" },
      { id: 11, domainId: 1, title: "削除済み", deleted: true, deletedAt: DELETED_AT },
      { id: 12, domainId: 1, title: "旧ロール" },
      { id: 13, domainId: 1, title: "ロールなし" },
    ]);
    await db.insert(findingLocations).values([
      { findingId: 10, endpointId: 1, roleId: 2 },
      { findingId: 10, endpointId: 2, roleId: 2, parameter: "id" },
      { findingId: 11, endpointId: 1, roleId: 2 },
      { findingId: 12, endpointId: 1, roleId: 3 },
      { findingId: 13, endpointId: 1 },
    ]);
    const res = await app.request("/api/domains/1/authz", { headers: member });
    expect((await readJson(res)).findings).toEqual([
      {
        endpointId: 1,
        roleId: 2,
        target: "OWN",
        findingId: 10,
        title: "一般で管理画面",
        status: "WIP",
      },
      {
        endpointId: 2,
        roleId: 2,
        target: "OWN",
        findingId: 10,
        title: "一般で管理画面",
        status: "WIP",
      },
    ]);
  });

  // findings.deleted の索引から読むと、全ドメインの Finding とその発生箇所を読む
  it("紐づく Finding は発生箇所の role_id の索引から読む", async () => {
    const { app, sqlite, member } = await setup();
    const prepare = vi.spyOn(sqlite, "prepare");
    await app.request("/api/domains/1/authz", { headers: member });
    const statement = prepare.mock.calls
      .map(([sql]) => sql)
      .find((sql) => /from "finding_locations"/.test(sql));
    prepare.mockRestore();
    if (!statement) throw new Error("finding_locations を読む文がありません");
    const plan = explainQueryPlan(sqlite, statement);
    expect(plan[0]).toMatch(/finding_locations_role_id_endpoint_id_idx \(role_id=\?\)/);
    expect(plan.join("\n")).not.toMatch(/findings_deleted_idx/);
  });

  it("削除済みドメインは一般ユーザーには 404", async () => {
    const { app, member } = await setup();
    expect((await app.request("/api/domains/3/authz", { headers: member })).status).toBe(404);
  });
});

describe("PUT /api/authz/cells", () => {
  it("行が無ければ作成し、指定しなかった値は既定（期待未設定・未確認）にする", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/authz/cells", member, {
      endpointId: 2,
      roleId: 2,
      actual: "DENY",
    });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toMatchObject({
      endpointId: 2,
      roleId: 2,
      expected: null,
      actual: "DENY",
      note: "",
    });
  });

  it("行があれば指定した値だけを更新し、他の値を保つ", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/authz/cells", member, {
      endpointId: 1,
      roleId: 2,
      actual: "DENY",
    });
    expect(await readJson(res)).toMatchObject({
      expected: "DENY",
      actual: "DENY",
      note: "一般でも見える",
    });

    const cleared = await send("PUT", "/api/authz/cells", member, {
      endpointId: 1,
      roleId: 2,
      expected: null,
    });
    expect((await readJson(cleared)).expected).toBeNull();
  });

  it("エンドポイントとロールが別ドメイン、または削除済みなら 404", async () => {
    const { member, send } = await setup();
    for (const target of [
      { endpointId: 4, roleId: 1 },
      { endpointId: 1, roleId: 4 },
      { endpointId: 3, roleId: 1 },
      { endpointId: 2, roleId: 3 },
    ]) {
      const res = await send("PUT", "/api/authz/cells", member, { ...target, actual: "DENY" });
      expect(res.status).toBe(404);
    }
  });

  it("値を1つも指定しないと 400", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/authz/cells", member, { endpointId: 1, roleId: 1 });
    expect(res.status).toBe(400);
  });
});

describe("他の利用者のデータ", () => {
  it("分割していないエンドポイントには書き込めない", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/authz/cells", member, {
      endpointId: 2,
      roleId: 2,
      target: "OTHER",
      actual: "ALLOW",
    });
    expect(res.status).toBe(400);
  });

  it("分割すると自分のデータと別のセルに書き込め、解除しても値を残して表示から外す", async () => {
    const { app, member, send } = await setup();
    const split = (value: boolean) =>
      send("PUT", "/api/authz/endpoints/1/split", member, { split: value });
    expect((await split(true)).status).toBe(200);
    const res = await send("PUT", "/api/authz/cells", member, {
      endpointId: 1,
      roleId: 2,
      target: "OTHER",
      expected: "DENY",
    });
    expect(res.status).toBe(200);
    const read = async () =>
      readJson(await app.request("/api/domains/1/authz", { headers: member }));
    const matrix = await read();
    expect(matrix.splitEndpointIds).toEqual([1]);
    expect(matrix.cells.filter((cell: { roleId: number }) => cell.roleId === 2)).toMatchObject([
      { target: "OTHER", expected: "DENY", actual: "UNVERIFIED" },
      { target: "OWN", expected: "DENY", actual: "ALLOW" },
    ]);

    expect((await split(false)).status).toBe(200);
    const unsplit = await read();
    expect(unsplit.splitEndpointIds).toEqual([]);
    expect(unsplit.cells).toContainEqual(expect.objectContaining({ target: "OTHER" }));
  });

  it("他の利用者のデータに削除されていない Finding が紐づいていると解除できない", async () => {
    const { db, member, send } = await setup();
    await db.insert(authzSplitEndpoints).values({ endpointId: 1 });
    await db.insert(findings).values([
      { id: 10, domainId: 1, title: "他人のデータ" },
      { id: 11, domainId: 1, title: "削除済み", deleted: true, deletedAt: DELETED_AT },
    ]);
    await db.insert(findingLocations).values([
      { findingId: 10, endpointId: 1, roleId: 2, target: "OTHER" },
      { findingId: 11, endpointId: 1, roleId: 1, target: "OTHER" },
    ]);
    const res = await send("PUT", "/api/authz/endpoints/1/split", member, { split: false });
    expect(res.status).toBe(409);

    await db.delete(findingLocations);
    await db.insert(findingLocations).values([
      { findingId: 11, endpointId: 1, roleId: 1, target: "OTHER" },
      { findingId: 10, endpointId: 1, roleId: 2, target: "OWN" },
    ]);
    const unsplit = await send("PUT", "/api/authz/endpoints/1/split", member, { split: false });
    expect(unsplit.status).toBe(200);
  });

  it("他の利用者のデータに紐づくロールを復元すると、分割を解除したエンドポイントを分割し直す", async () => {
    const { db, admin, send } = await setup();
    await db.insert(findings).values({ id: 10, domainId: 1, title: "他人のデータ" });
    await db
      .insert(findingLocations)
      .values({ findingId: 10, endpointId: 2, roleId: 3, target: "OTHER" });
    expect((await send("PUT", "/api/authz/roles/3/restore", admin)).status).toBe(200);
    expect(await db.select().from(authzSplitEndpoints)).toEqual([{ endpointId: 2 }]);
  });

  it("別ドメインや削除済みのエンドポイントは 404", async () => {
    const { member, send } = await setup();
    for (const id of [3, 99]) {
      const res = await send("PUT", `/api/authz/endpoints/${id}/split`, member, { split: true });
      expect(res.status).toBe(404);
    }
  });
});

describe("ロール", () => {
  it("作成すると末尾に並べ、同じ名前の有効なロールがあれば 409", async () => {
    const { member, send } = await setup();
    const created = await send("POST", "/api/domains/1/authz/roles", member, { name: "閲覧者" });
    expect(created.status).toBe(201);
    expect(await readJson(created)).toMatchObject({ domainId: 1, name: "閲覧者", sortOrder: 3 });

    const duplicate = await send("POST", "/api/domains/1/authz/roles", member, { name: "一般" });
    expect(duplicate.status).toBe(409);
  });

  it("削除済みと同じ名前は作成でき、別ドメインの同名とは衝突しない", async () => {
    const { member, send } = await setup();
    expect(
      (await send("POST", "/api/domains/1/authz/roles", member, { name: "旧ロール" })).status,
    ).toBe(201);
    expect(
      (await send("POST", "/api/domains/2/authz/roles", member, { name: "一般" })).status,
    ).toBe(201);
  });

  it("名前の変更で同じ名前にすると 409", async () => {
    const { member, send } = await setup();
    expect((await send("PUT", "/api/authz/roles/2", member, { name: "管理者" })).status).toBe(409);
    const renamed = await send("PUT", "/api/authz/roles/2", member, { name: "利用者" });
    expect(await readJson(renamed)).toMatchObject({ id: 2, name: "利用者" });
  });

  it("並べ替えは指定した順に sortOrder を振り直す", async () => {
    const { member, send } = await setup();
    const res = await send("PUT", "/api/domains/1/authz/roles/order", member, {
      roleIds: [2, 1],
    });
    expect(res.status).toBe(200);
    expect(await readJson(res)).toEqual([
      { id: 2, name: "一般", sortOrder: 0 },
      { id: 1, name: "管理者", sortOrder: 1 },
    ]);
  });

  it("並べ替えはドメインの有効なロールをすべて過不足なく指定しないと 400", async () => {
    const { member, send, app } = await setup();
    for (const roleIds of [[2], [2, 1, 4], [2, 1, 3]]) {
      const res = await send("PUT", "/api/domains/1/authz/roles/order", member, { roleIds });
      expect(res.status).toBe(400);
    }
    const other = await readJson(await app.request("/api/domains/2/authz", { headers: member }));
    expect(other.roles).toEqual([{ id: 4, name: "管理者", sortOrder: 0 }]);
  });

  it("削除は管理者だけ。復元は同じ名前の有効なロールがあると 409", async () => {
    const { member, admin, send, app } = await setup();
    expect((await send("DELETE", "/api/authz/roles/2", member)).status).toBe(403);
    expect((await send("DELETE", "/api/authz/roles/2", admin)).status).toBe(200);

    const deleted = await readJson(
      await app.request("/api/domains/1/authz/roles?deleted=only", { headers: admin }),
    );
    expect(deleted.map((role: { id: number }) => role.id)).toEqual([2, 3]);

    await send("POST", "/api/domains/1/authz/roles", member, { name: "一般" });
    const conflict = await send("PUT", "/api/authz/roles/2/restore", admin);
    expect(conflict.status).toBe(409);

    const restored = await send("PUT", "/api/authz/roles/3/restore", admin);
    expect(await readJson(restored)).toMatchObject({ id: 3, deleted: false, deletedAt: null });
  });

  it("削除済みロールの一覧は管理者だけ", async () => {
    const { app, member } = await setup();
    const res = await app.request("/api/domains/1/authz/roles?deleted=only", { headers: member });
    expect(res.status).toBe(403);
  });
});
