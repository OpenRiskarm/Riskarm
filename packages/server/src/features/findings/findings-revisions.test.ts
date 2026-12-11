import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  domains,
  endpoints,
  findings as findingsTable,
  perspectives,
  revisions,
  testItems,
  users,
} from "../../db/schema";
import { createTestApp, getToken, readJson } from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";
import { users as usersRouter } from "../users";
import { findings } from "./index";

const MEMBER = { id: 1, username: "member1", isAdmin: false };
const REVIEWER = { id: 2, username: "member2", isAdmin: false };
const ADMIN = { id: 3, username: "admin", isAdmin: true };

async function setup() {
  const { app, db } = createTestApp({
    routes: { "/api/findings": findings, "/api/users": usersRouter },
  });
  await seedUsers(db, [MEMBER, REVIEWER, ADMIN]);
  await db.insert(domains).values({ id: 10, name: "D", url: "https://example.com" });
  await db.insert(endpoints).values([
    { id: 1, domainId: 10, method: "GET", path: "/search" },
    { id: 2, domainId: 10, method: "POST", path: "/login" },
  ]);
  await db.insert(perspectives).values({ id: 7, title: "SQLi" });
  await db.insert(testItems).values({ id: 11, domainId: 10, endpointId: 2, perspectiveId: 7 });
  await db.insert(findingsTable).values({
    id: 100,
    title: "XSS",
    domainId: 10,
    assignedUserId: MEMBER.id,
    description: "説明",
    createdAt: "2026-09-01T00:00:00.000Z",
  });
  const tokens = {
    member: await getToken(MEMBER),
    reviewer: await getToken(REVIEWER),
    admin: await getToken(ADMIN),
  };
  const send = async (token: keyof typeof tokens, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { Authorization: `Bearer ${tokens[token]}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await readJson(res) };
  };
  const changedFields = async () =>
    (
      await db
        .select({ version: revisions.version, changedFields: revisions.changedFields })
        .from(revisions)
        .where(eq(revisions.entityType, "finding"))
        .orderBy(revisions.entityId, revisions.version)
    ).map((row) => row.changedFields);
  const version = async (id = 100) =>
    (await db.select().from(findingsTable).where(eq(findingsTable.id, id)).get())?.version ?? 0;
  return { db, send, changedFields, version };
}

describe("Finding の更新履歴", () => {
  it("編集の保存で、変わった項目だけをバージョンとして残す", async () => {
    const { send, changedFields } = await setup();

    const res = await send("member", "PUT", "/api/findings/100", {
      title: "XSS（反射型）",
      description: "説明",
      version: 1,
    });

    expect(res.status).toBe(200);
    expect(await changedFields()).toEqual([["title"]]);
  });

  it("発生箇所を省略しても、診断項目から加わった発生箇所を変更として残す", async () => {
    const { send, changedFields } = await setup();

    await send("member", "PUT", "/api/findings/100", { testItemIds: [11], version: 1 });

    expect(await changedFields()).toEqual([["locations", "testItemIds"]]);
    const v1 = await send("member", "GET", "/api/findings/100/revisions/1");
    expect(v1.body.snapshot).toMatchObject({ locations: [], testItems: [] });
    const v2 = await send("member", "GET", "/api/findings/100/revisions/2");
    expect(v2.body.snapshot.locations).toEqual([
      expect.objectContaining({ endpointId: 2, method: "POST", path: "/login" }),
    ]);
    expect(v2.body.snapshot.testItems).toEqual([expect.objectContaining({ id: 11 })]);
  });

  it("バージョンが合わず保存しなかったときは残さない", async () => {
    const { send, changedFields } = await setup();

    const res = await send("member", "PUT", "/api/findings/100", { title: "別", version: 9 });

    expect(res.status).toBe(409);
    expect(await changedFields()).toEqual([]);
  });

  it("進捗・担当者・レビュアーの変更を残す", async () => {
    const { send, changedFields } = await setup();

    await send("member", "PUT", "/api/findings/100/assign-reviewer", {
      reviewerUserId: REVIEWER.id,
      version: 1,
    });
    await send("member", "PUT", "/api/findings/100/progress", { action: "next", version: 2 });
    await send("admin", "PUT", "/api/findings/100/assign", {
      assignedUserId: ADMIN.id,
      version: 3,
    });

    expect(await changedFields()).toEqual([["reviewerUserId"], ["status"], ["assignedUserId"]]);
  });

  it("削除と復元を残し、削除済みの再削除は空の差分にして一覧に出さない", async () => {
    const { send, changedFields, version } = await setup();

    await send("admin", "DELETE", "/api/findings/100");
    await send("admin", "DELETE", "/api/findings/100");
    await send("admin", "PUT", "/api/findings/100/restore");

    expect(await version()).toBe(4);
    expect(await changedFields()).toEqual([["deleted"], [], ["deleted"]]);
    const list = await send("admin", "GET", "/api/findings/100/revisions");
    expect(list.body.items.map((item: { version: number }) => item.version)).toEqual([4, 2]);
  });

  it("一括操作の変更を Finding ごとに残す", async () => {
    const { db, send, changedFields } = await setup();
    await db.insert(findingsTable).values({ id: 101, title: "CSRF", domainId: 10 });

    await send("admin", "PUT", "/api/findings/bulk/assign", {
      findingIds: [100, 101],
      assignedUserId: REVIEWER.id,
    });
    await send("admin", "PUT", "/api/findings/bulk/assign-reviewer", {
      findingIds: [100, 101],
      reviewerUserId: ADMIN.id,
    });
    await send("admin", "POST", "/api/findings/bulk/delete", { findingIds: [100, 101] });
    await send("admin", "POST", "/api/findings/bulk/restore", { findingIds: [100, 101] });

    const steps = [["assignedUserId"], ["reviewerUserId"], ["deleted"], ["deleted"]];
    expect(await changedFields()).toEqual([...steps, ...steps]);
  });

  it("ユーザーの削除で担当者・レビュアーを外した変更も、バージョンを上げて残す", async () => {
    const { send, changedFields, version } = await setup();
    await send("member", "PUT", "/api/findings/100/assign-reviewer", {
      reviewerUserId: REVIEWER.id,
      version: 1,
    });

    expect((await send("admin", "DELETE", `/api/users/${REVIEWER.id}`)).status).toBe(200);

    expect(await version()).toBe(3);
    expect(await changedFields()).toEqual([["reviewerUserId"], ["reviewerUserId"]]);
    const v2 = await send("admin", "GET", "/api/findings/100/revisions/2");
    expect(v2.body.snapshot).toMatchObject({ reviewerUserId: REVIEWER.id, reviewerUser: null });
    const v3 = await send("admin", "GET", "/api/findings/100/revisions/3");
    expect(v3.body.snapshot).toMatchObject({ reviewerUserId: null });
  });

  describe("GET /api/findings/:id/revisions", () => {
    it("新しい順に、変更後のバージョン・変わった項目・更新したユーザーを返す", async () => {
      const { send } = await setup();
      await send("member", "PUT", "/api/findings/100", { title: "A", version: 1 });

      const res = await send("member", "GET", "/api/findings/100/revisions");

      expect(res.body).toEqual({
        currentVersion: 2,
        oldestVersion: 1,
        createdAt: "2026-09-01T00:00:00.000Z",
        items: [
          {
            version: 2,
            changedFields: ["title"],
            user: { id: MEMBER.id, username: MEMBER.username },
            createdAt: expect.any(String),
          },
        ],
      });
    });

    it("一般のユーザーは削除済みの Finding の履歴を見られない", async () => {
      const { send } = await setup();
      await send("admin", "DELETE", "/api/findings/100");

      expect((await send("member", "GET", "/api/findings/100/revisions")).status).toBe(404);
      expect((await send("member", "GET", "/api/findings/100/revisions/1")).status).toBe(404);
      expect((await send("admin", "GET", "/api/findings/100/revisions")).status).toBe(200);
    });
  });

  describe("GET /api/findings/:id/revisions/:version", () => {
    it("指定のバージョンの内容を返し、削除されたユーザーは id を残して null にする", async () => {
      const { db, send } = await setup();
      await send("member", "PUT", "/api/findings/100", { title: "A", version: 1 });
      await send("admin", "PUT", "/api/findings/100/assign", {
        assignedUserId: REVIEWER.id,
        version: 2,
      });
      await db.delete(users).where(eq(users.id, MEMBER.id));

      const res = await send("admin", "GET", "/api/findings/100/revisions/1");

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        version: 1,
        snapshot: expect.objectContaining({
          title: "XSS",
          description: "説明",
          status: "NOT_STARTED",
          assignedUserId: MEMBER.id,
          assignedUser: null,
          reviewerUser: null,
          deleted: false,
        }),
      });
      const current = await send("admin", "GET", "/api/findings/100/revisions/3");
      expect(current.body.snapshot).toMatchObject({
        title: "A",
        assignedUser: { id: REVIEWER.id, username: REVIEWER.username },
      });
    });

    it("記録の無いバージョンと今より新しいバージョンは 404", async () => {
      const { send } = await setup();

      expect((await send("member", "GET", "/api/findings/100/revisions/2")).status).toBe(404);
      expect((await send("member", "GET", "/api/findings/100/revisions/1")).status).toBe(200);
    });
  });
});
