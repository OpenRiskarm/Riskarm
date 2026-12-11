import {
  type DomainResponse,
  domainListResponseSchema,
  domainResponseSchema,
} from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { domains as domainsTable, endpoints as endpointsTable } from "../../db/schema";
import {
  createMockNotifications,
  createTestApp,
  getToken,
  readJson,
} from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { domains } from "./index";
import { DOMAIN_NOT_FOUND } from "./query";
import { deleteDomainResponseSchema } from "./schema";

async function createDomainsTestApp() {
  const mockNotifications = createMockNotifications();
  const { app, db, sqlite } = createTestApp({
    routes: { "/api/domains": domains },
    notifications: mockNotifications,
  });

  await seedUsers(db, [MEMBER, ADMIN]);
  const memberToken = await getToken(MEMBER);
  const adminToken = await getToken(ADMIN);

  return { app, memberToken, adminToken, mockNotifications, db, sqlite };
}

describe("Domains Feature (M1-5 Minimal CRUD)", () => {
  it("GET /api/domains はページングし、削除済みは deleted=only で管理者だけが見られる", async () => {
    const { app, memberToken, adminToken, db } = await createDomainsTestApp();
    const member = { Authorization: `Bearer ${memberToken}` };
    const admin = { Authorization: `Bearer ${adminToken}` };
    const list = async (query: string, headers = member) => {
      const res = await app.request(`/api/domains?${query}`, { headers });
      expect(res.status).toBe(200);
      return domainListResponseSchema.parse(await readJson(res));
    };

    expect(await list("")).toEqual({ items: [], total: 0, page: 1, pageSize: 50 });

    await db.insert(domainsTable).values([
      { id: 1, name: "beta", url: "https://b.example.com", startDate: "2026-02-01" },
      { id: 2, name: "Alpha", description: "検索対象", startDate: "2026-03-01" },
      { id: 3, name: "gamma", startDate: "2026-01-01" },
      { id: 4, name: "Deleted", deleted: true, deletedAt: "2026-01-01T00:00:00.000Z" },
    ]);

    const byName = await list("sort=name&pageSize=25");
    expect(byName.items.map((d) => d.id)).toEqual([2, 1, 3]);
    expect(byName.total).toBe(3);
    expect(byName.items[0]).not.toHaveProperty("surveyItems");

    expect((await list("sort=startDate&order=desc")).items.map((d) => d.id)).toEqual([2, 1, 3]);
    expect((await list("sort=id&order=desc")).items.map((d) => d.id)).toEqual([3, 2, 1]);
    expect((await list(`q=${encodeURIComponent("検索")}`)).items.map((d) => d.id)).toEqual([2]);
    expect((await list("q=b.example")).items.map((d) => d.id)).toEqual([1]);
    expect((await list("name=ALPHA")).items.map((d) => d.id)).toEqual([2]);
    // 列ごとの検索は、その列だけを見る
    expect(
      (await list(`description=${encodeURIComponent("検索")}`)).items.map((d) => d.id),
    ).toEqual([2]);
    expect((await list("url=b.example")).items.map((d) => d.id)).toEqual([1]);
    expect((await list("name=b.example")).items).toEqual([]);

    expect((await app.request("/api/domains?deleted=only", { headers: member })).status).toBe(403);
    expect((await list("deleted=only", admin)).items.map((d) => d.id)).toEqual([4]);
    expect((await app.request("/api/domains?sort=password", { headers: admin })).status).toBe(400);
  });

  it("GET /api/domains/options は有効なドメインを名前順で返す", async () => {
    const { app, memberToken, db } = await createDomainsTestApp();
    await db.insert(domainsTable).values([
      { id: 1, name: "beta" },
      { id: 2, name: "Alpha", url: "https://alpha.example.com" },
      { id: 3, name: "Deleted", deleted: true },
    ]);
    const res = await app.request("/api/domains/options", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(await readJson(res)).toEqual([
      { id: 2, label: "Alpha", url: "https://alpha.example.com" },
      { id: 1, label: "beta", url: "" },
    ]);
  });

  it("GET /api/domains/:id returns domain details or 404", async () => {
    const { app, memberToken, adminToken, db } = await createDomainsTestApp();

    await db.insert(domainsTable).values([
      {
        id: 10,
        name: "Example Target",
        description: "Test description",
        url: "https://target.local",
        deleted: false,
      },
      {
        id: 20,
        name: "Deleted Target",
        deleted: true,
        deletedAt: new Date().toISOString(),
      },
    ]);

    const res = await app.request("/api/domains/10", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(200);
    const data: DomainResponse = domainResponseSchema.parse(await readJson(res));
    expect(data.name).toBe("Example Target");

    const resBadId = await app.request("/api/domains/abc", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(resBadId.status).toBe(400);

    const resZeroId = await app.request("/api/domains/0", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(await readJson(resZeroId)).toMatchObject({ error: "IDは正の整数である必要があります" });

    const resNotFound = await app.request("/api/domains/999", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(resNotFound.status).toBe(404);
    expect(await readJson(resNotFound)).toEqual({ error: DOMAIN_NOT_FOUND });

    const resDeletedMember = await app.request("/api/domains/20", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(resDeletedMember.status).toBe(404);

    const resDeletedAdmin = await app.request("/api/domains/20", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resDeletedAdmin.status).toBe(200);
  });

  it("POST /api/domains creates a new domain, validates input, and publishes a domain.created event", async () => {
    const { app, memberToken, mockNotifications } = await createDomainsTestApp();

    const res = await app.request("/api/domains", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "New Domain @everyone [hack]",
        description: "Testing create",
        url: "https://new.example.com",
        surveyItems: ["Web診断", "ネットワーク診断"],
      }),
    });

    expect(res.status).toBe(201);
    const data: DomainResponse = domainResponseSchema.parse(await readJson(res));
    expect(data.name).toBe("New Domain @everyone [hack]");
    expect(data.surveyItems).toEqual(["Web診断", "ネットワーク診断"]);
    expect(data.deleted).toBe(false);

    // 文面のエスケープはアダプタの責務。ポートへは生の名前がそのまま渡る
    expect(mockNotifications.events).toContainEqual(
      expect.objectContaining({
        kind: "domain.created",
        actor: "member",
        domain: expect.objectContaining({ name: "New Domain @everyone [hack]" }),
      }),
    );

    const resEmptyName = await app.request("/api/domains", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "" }),
    });
    expect(resEmptyName.status).toBe(400);

    const resBadUrl = await app.request("/api/domains", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Bad URL", url: "javascript:alert(1)" }),
    });
    expect(resBadUrl.status).toBe(400);

    const resEmptyDate = await app.request("/api/domains", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Date Test", startDate: "", endDate: null }),
    });
    expect(resEmptyDate.status).toBe(201);

    const resInvalidCalendarDate = await app.request("/api/domains", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Bad Date", startDate: "2026-02-30" }),
    });
    expect(resInvalidCalendarDate.status).toBe(400);
    // 画面は error をそのままトーストに出すため、文言で返す
    expect((await readJson(resInvalidCalendarDate)).error).toBe("存在しない日付です");
  });

  it("URL を変えると、新しいオリジンを明示したエンドポイントを空のオリジンにそろえる（衝突する行と削除済みは残す）", async () => {
    const { app, memberToken, db } = await createDomainsTestApp();
    await db.insert(domainsTable).values({ id: 1, name: "d", url: "https://old.example.com" });
    await db.insert(endpointsTable).values([
      { id: 1, domainId: 1, origin: "", method: "GET", path: "/a" },
      { id: 2, domainId: 1, origin: "https://new.example.com", method: "GET", path: "/a" },
      { id: 3, domainId: 1, origin: "https://new.example.com", method: "POST", path: "/b" },
      { id: 4, domainId: 1, origin: "https://other.example.com", method: "GET", path: "/c" },
      {
        id: 5,
        domainId: 1,
        origin: "https://new.example.com",
        method: "GET",
        path: "/d",
        deleted: true,
        deletedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);

    const res = await app.request("/api/domains/1", {
      method: "PUT",
      headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://NEW.example.com/app" }),
    });
    expect(res.status).toBe(200);

    const rows = await db
      .select({
        id: endpointsTable.id,
        origin: endpointsTable.origin,
        version: endpointsTable.version,
      })
      .from(endpointsTable)
      .orderBy(endpointsTable.id);
    expect(rows).toEqual([
      { id: 1, origin: "", version: 1 },
      { id: 2, origin: "https://new.example.com", version: 1 },
      { id: 3, origin: "", version: 2 },
      { id: 4, origin: "https://other.example.com", version: 1 },
      { id: 5, origin: "https://new.example.com", version: 1 },
    ]);
  });

  it("ドメインを更新できなかったとき（一般ユーザーが削除済みを更新）はエンドポイントもそろえない", async () => {
    const { app, memberToken, db } = await createDomainsTestApp();
    await db.insert(domainsTable).values({
      id: 1,
      name: "d",
      url: "https://old.example.com",
      deleted: true,
      deletedAt: "2026-01-01T00:00:00.000Z",
    });
    await db
      .insert(endpointsTable)
      .values({ id: 1, domainId: 1, origin: "https://new.example.com", method: "GET", path: "/a" });

    const res = await app.request("/api/domains/1", {
      method: "PUT",
      headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://new.example.com" }),
    });
    expect(res.status).toBe(404);
    const [row] = await db.select().from(endpointsTable);
    expect(row).toMatchObject({ origin: "https://new.example.com", version: 1 });
  });

  it("PUT /api/domains/:id updates domain fields without wiping unspecified fields", async () => {
    const { app, memberToken, mockNotifications, db } = await createDomainsTestApp();

    const [domain] = await db
      .insert(domainsTable)
      .values({
        name: "Original Name",
        description: "Original Description",
        url: "https://orig.example.com",
        surveyItems: ["Original Survey"],
      })
      .returning();

    const resBadId = await app.request("/api/domains/abc", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "New" }),
    });
    expect(resBadId.status).toBe(400);

    const resUpdate = await app.request(`/api/domains/${domain.id}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Updated Name",
      }),
    });

    expect(resUpdate.status).toBe(200);
    const data: DomainResponse = domainResponseSchema.parse(await readJson(resUpdate));
    expect(data.name).toBe("Updated Name");
    expect(data.description).toBe("Original Description");
    expect(data.url).toBe("https://orig.example.com");
    expect(data.surveyItems).toEqual(["Original Survey"]);
    expect(mockNotifications.events).toContainEqual({
      kind: "domain.updated",
      actor: "member",
      domain: { id: domain.id, name: "Updated Name" },
    });

    const resEmptyBody = await app.request(`/api/domains/${domain.id}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(resEmptyBody.status).toBe(400);

    const resEmptyDateOnly = await app.request(`/api/domains/${domain.id}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ startDate: "" }),
    });
    expect(resEmptyDateOnly.status).toBe(400);

    const resNotFound = await app.request("/api/domains/999", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Missing" }),
    });
    expect(resNotFound.status).toBe(404);
  });

  it("DELETE /api/domains/:id and PUT /api/domains/:id/restore enforce admin permissions", async () => {
    const { app, memberToken, adminToken, mockNotifications, db } = await createDomainsTestApp();

    const [domain] = await db
      .insert(domainsTable)
      .values({
        name: "Target To Delete",
      })
      .returning();

    const resMemberDelete = await app.request(`/api/domains/${domain.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(resMemberDelete.status).toBe(403);

    const resBadIdDelete = await app.request("/api/domains/abc", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resBadIdDelete.status).toBe(400);

    const resAdminDelete = await app.request(`/api/domains/${domain.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resAdminDelete.status).toBe(200);
    const deleteData = deleteDomainResponseSchema.parse(await readJson(resAdminDelete));
    expect(deleteData.success).toBe(true);
    expect(deleteData.id).toBe(domain.id);
    expect(mockNotifications.events).toContainEqual({
      kind: "domain.deleted",
      actor: ADMIN.username,
      domain: { id: domain.id, name: "Target To Delete" },
    });

    // 削除済みの再削除は冪等に 200
    const resAlreadyDeleted = await app.request(`/api/domains/${domain.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resAlreadyDeleted.status).toBe(200);

    const resMissing = await app.request("/api/domains/9999", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resMissing.status).toBe(404);

    const resUpdateDeleted = await app.request(`/api/domains/${domain.id}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Try Update" }),
    });
    expect(resUpdateDeleted.status).toBe(404);

    // 管理者は削除済みドメインも編集できる
    const resAdminUpdateDeleted = await app.request(`/api/domains/${domain.id}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Admin Update" }),
    });
    expect(resAdminUpdateDeleted.status).toBe(200);

    const resMemberRestore = await app.request(`/api/domains/${domain.id}/restore`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(resMemberRestore.status).toBe(403);

    const resBadIdRestore = await app.request("/api/domains/abc/restore", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resBadIdRestore.status).toBe(400);

    const resAdminRestore = await app.request(`/api/domains/${domain.id}/restore`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resAdminRestore.status).toBe(200);
    const restoredData: DomainResponse = domainResponseSchema.parse(
      await readJson(resAdminRestore),
    );
    expect(restoredData.deleted).toBe(false);
    expect(restoredData.deletedAt).toBeNull();
    expect(mockNotifications.events).toContainEqual({
      kind: "domain.restored",
      actor: ADMIN.username,
      // 直前の管理者編集で名称が変わっている
      domain: { id: domain.id, name: "Admin Update" },
    });

    // 未削除の復元も冪等に 200
    const resNotDeletedRestore = await app.request(`/api/domains/${domain.id}/restore`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resNotDeletedRestore.status).toBe(200);

    const resMissingRestore = await app.request("/api/domains/9999/restore", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resMissingRestore.status).toBe(404);
  });

  it("期間の逆転を拒否し、日付は YYYY-MM-DD で保存する（CSV経路と同じ規則）", async () => {
    const { app, memberToken } = await createDomainsTestApp();

    const post = (body: unknown) =>
      app.request("/api/domains", {
        method: "POST",
        headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    const reversed = await post({
      name: "逆転期間",
      startDate: "2026-09-10",
      endDate: "2026-09-01",
    });
    expect(reversed.status).toBe(400);

    const iso = await post({
      name: "ISO日時",
      startDate: "2026-09-01T12:34:56Z",
      endDate: "2026-09-10T00:00:00Z",
    });
    expect(iso.status).toBe(201);
    const created = await readJson(iso);
    expect(created.startDate).toBe("2026-09-01");
    expect(created.endDate).toBe("2026-09-10");
    // 調査項目は未指定なら空配列（UIの「空行1つ」を保存値に持ち込まない）
    expect(created.surveyItems).toEqual([]);

    // 片方だけの更新でも、既存値と突き合わせて逆転を防ぐ（APIは信頼境界）
    const reversedPartial = await app.request(`/api/domains/${created.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2030-01-01" }),
    });
    expect(reversedPartial.status).toBe(400);

    const okPartial = await app.request(`/api/domains/${created.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2026-09-05" }),
    });
    expect(okPartial.status).toBe(200);

    const reversedUpdate = await app.request(`/api/domains/${created.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2026-09-20", endDate: "2026-09-02" }),
    });
    expect(reversedUpdate.status).toBe(400);

    // 片方だけの作成は、欠けた側を「今日」で埋めた後の期間で判定する
    expect((await post({ name: "未来開始", startDate: "2099-01-01" })).status).toBe(400);
    expect((await post({ name: "過去終了", endDate: "2000-01-01" })).status).toBe(400);
  });

  it("削除済みドメインの片側更新は、期間の判定より先に 404 になる", async () => {
    const { app, adminToken, memberToken } = await createDomainsTestApp();

    const created = await readJson(
      await app.request("/api/domains", {
        method: "POST",
        headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "削除予定", startDate: "2026-09-01", endDate: "2026-09-10" }),
      }),
    );
    await app.request(`/api/domains/${created.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    const res = await app.request(`/api/domains/${created.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2030-01-01" }),
    });
    expect(res.status).toBe(404);
  });

  it("requires authentication on all endpoints", async () => {
    const { app } = await createDomainsTestApp();

    const endpoints = [
      { method: "GET", path: "/api/domains" },
      { method: "GET", path: "/api/domains/1" },
      { method: "POST", path: "/api/domains" },
      { method: "PUT", path: "/api/domains/1" },
      { method: "DELETE", path: "/api/domains/1" },
      { method: "PUT", path: "/api/domains/1/restore" },
    ];

    for (const ep of endpoints) {
      const res = await app.request(ep.path, { method: ep.method });
      expect(res.status).toBe(401);
    }
  });
});
