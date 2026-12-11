import { DEFAULT_REPORT_SECTIONS, VERSION_CONFLICT } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains as domainsTable, endpoints, revisions } from "../../db/schema";
import { createTestApp, getToken, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { domains } from "./index";

async function setup() {
  const { app, db } = createTestApp({ routes: { "/api/domains": domains } });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domainsTable).values({
    id: 1,
    name: "example",
    url: "https://example.com",
    startDate: "2026-10-01",
    endDate: "2026-10-31",
    createdAt: "2026-09-01T00:00:00.000Z",
  });
  const tokens = { member: await getToken(MEMBER), admin: await getToken(ADMIN) };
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
        .select({ changedFields: revisions.changedFields })
        .from(revisions)
        .where(eq(revisions.entityType, "domain"))
        .orderBy(revisions.version)
    ).map((row) => row.changedFields);
  return { db, send, changedFields };
}

describe("ドメインの更新履歴", () => {
  it("基本情報・報告書の設定・削除と復元の変更を残す", async () => {
    const { db, send, changedFields } = await setup();

    await send("member", "PUT", "/api/domains/1", { name: "example2", url: "https://example.com" });
    await send("member", "PUT", "/api/domains/1/report-config", {
      layout: "cover",
      author: null,
      sections: DEFAULT_REPORT_SECTIONS,
      version: 1,
    });
    await send("admin", "DELETE", "/api/domains/1");
    await send("admin", "PUT", "/api/domains/1/restore");

    // 既定の構成を初めて保存しただけでは、構成は変わったとみなさない
    expect(await changedFields()).toEqual([["name"], ["reportLayout"], ["deleted"], ["deleted"]]);
    expect((await db.select().from(domainsTable).get())?.version).toBe(5);
    const v2 = await send("member", "GET", "/api/domains/1/revisions/2");
    expect(v2.body.snapshot).toMatchObject({
      name: "example2",
      reportLayout: "standard",
      reportSections: DEFAULT_REPORT_SECTIONS,
      deleted: false,
    });
  });

  it("一般のユーザーは削除済みのドメインの履歴を見られない", async () => {
    const { send } = await setup();
    await send("admin", "DELETE", "/api/domains/1");

    expect((await send("member", "GET", "/api/domains/1/revisions")).status).toBe(404);
    const list = await send("admin", "GET", "/api/domains/1/revisions");
    expect(list.body).toMatchObject({
      currentVersion: 2,
      createdAt: "2026-09-01T00:00:00.000Z",
      items: [{ version: 2, changedFields: ["deleted"] }],
    });
  });

  it("version を送ると、一致するときだけ更新し、一致しなければ 409 にして履歴も残さない", async () => {
    const { db, send, changedFields } = await setup();

    const updated = await send("member", "PUT", "/api/domains/1", { name: "A", version: 1 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ name: "A" });

    const stale = await send("member", "PUT", "/api/domains/1", { name: "B", version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION_CONFLICT);
    expect(await db.select().from(domainsTable).get()).toMatchObject({ name: "A", version: 2 });
    expect(await changedFields()).toEqual([["name"]]);

    // version だけでは更新する項目が無い
    expect((await send("member", "PUT", "/api/domains/1", { version: 2 })).status).toBe(400);
    expect(
      (await send("member", "PUT", "/api/domains/999", { name: "B", version: 1 })).status,
    ).toBe(404);
  });

  it("version を送った URL の変更は、更新できたときだけエンドポイントのオリジンをそろえる", async () => {
    const { db, send } = await setup();
    await db
      .insert(endpoints)
      .values({ id: 1, domainId: 1, origin: "https://new.example.com", method: "GET", path: "/a" });
    const endpoint = () => db.select().from(endpoints).get();
    // 他の更新で、送る URL と同じ URL の次のバージョンになっている
    await send("member", "PUT", "/api/domains/1", { url: "https://new.example.com/app" });
    await db.update(endpoints).set({ origin: "https://new.example.com", version: 1 });

    const stale = await send("member", "PUT", "/api/domains/1", {
      url: "https://new.example.com/app",
      version: 1,
    });
    expect(stale.status).toBe(409);
    expect(await endpoint()).toMatchObject({ origin: "https://new.example.com", version: 1 });

    const updated = await send("member", "PUT", "/api/domains/1", {
      url: "https://new.example.com/app",
      version: 2,
    });
    expect(updated.status).toBe(200);
    expect(await endpoint()).toMatchObject({ origin: "", version: 2 });
  });

  it("古い version で期間の片方だけを送ると、今の期間と比べずに 409 にする", async () => {
    const { send } = await setup();
    await send("member", "PUT", "/api/domains/1", {
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });

    // 取得したときの期間（10/1〜10/31）では正しいが、今の開始日（12/1）より前になる
    const stale = await send("member", "PUT", "/api/domains/1", {
      endDate: "2026-10-15",
      version: 1,
    });

    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION_CONFLICT);
  });
});
