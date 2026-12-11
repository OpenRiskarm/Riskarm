import { DOMAIN_LIMITS, MAX_DOMAIN_IMPORT_ROWS } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { domains as domainsTable } from "../../db/schema";
import {
  createMockNotifications,
  createTestApp,
  getToken,
  readJson,
} from "../../test/create-test-app";
import { MEMBER, seedUsers } from "../../test/seed";
import {
  chunkByBoundParameters,
  D1_MAX_BOUND_PARAMETERS,
  MAX_BULK_BODY_BYTES,
} from "./bulk-create";
import { domains } from "./index";

async function createBulkTestApp() {
  const mockNotifications = createMockNotifications();
  const { app, db } = createTestApp({
    routes: {
      "/api/domains": domains,
    },
    notifications: mockNotifications,
  });
  await seedUsers(db, [
    {
      id: 1,
      username: "member",
      isAdmin: false,
    },
    {
      id: 2,
      username: "admin_user",
      isAdmin: true,
    },
  ]);

  const memberToken = await getToken(MEMBER);
  const adminToken = await getToken({ id: 2, username: "admin_user", isAdmin: true });

  return { app, memberToken, adminToken, db, mockNotifications };
}

describe("POST /api/domains/bulk", () => {
  const post = (
    app: Awaited<ReturnType<typeof createBulkTestApp>>["app"],
    token: string | undefined,
    body: unknown,
  ) =>
    app.request("/api/domains/bulk", {
      method: "POST",
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

  it("未認証は 401、一般ユーザーは 403", async () => {
    const { app, memberToken } = await createBulkTestApp();
    const body = { domains: [{ name: "example.com" }] };
    expect((await post(app, undefined, body)).status).toBe(401);
    expect((await post(app, memberToken, body)).status).toBe(403);
  });

  it("空の配列や検証できない行は 400", async () => {
    const { app, adminToken, db } = await createBulkTestApp();
    expect((await post(app, adminToken, { domains: [] })).status).toBe(400);
    const res = await post(app, adminToken, {
      domains: [{ name: "ok.example.com" }, { name: "bad", url: "ftp://invalid.example.com" }],
    });
    expect(res.status).toBe(400);
    expect(await db.select().from(domainsTable).all()).toHaveLength(0);
  });

  it("管理者は行を登録でき、URL を正規化し、件数を返して通知する", async () => {
    const { app, adminToken, db, mockNotifications } = await createBulkTestApp();
    const res = await post(app, adminToken, {
      domains: [
        {
          name: "domain1.com",
          description: "ドメイン1",
          url: "domain1.com",
          startDate: "2026-09-01",
          endDate: "2026-09-10",
          surveyItems: ["Web", "API"],
        },
        { name: "domain2.org", url: "http://domain2.org" },
      ],
    });

    expect(res.status).toBe(201);
    expect(await readJson(res)).toEqual({ created: 2 });

    const rows = await db.select().from(domainsTable).all();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: "domain1.com",
      description: "ドメイン1",
      // スキームの無い URL は https:// を補い、WHATWG の正規形で保存する
      url: "https://domain1.com/",
      startDate: "2026-09-01",
      endDate: "2026-09-10",
      surveyItems: ["Web", "API"],
      deleted: false,
    });
    expect(rows[1]).toMatchObject({ url: "http://domain2.org/", description: "", surveyItems: [] });

    expect(mockNotifications.events).toContainEqual({
      kind: "domain.bulkCreated",
      actor: "admin_user",
      count: 2,
    });
  });

  it("説明と診断実施項目の長さの上限を超える行は 400", async () => {
    const { app, adminToken } = await createBulkTestApp();
    expect(
      (await post(app, adminToken, { domains: [{ name: "a", description: "x".repeat(10_001) }] }))
        .status,
    ).toBe(400);
    expect(
      (await post(app, adminToken, { domains: [{ name: "a", surveyItems: ["x".repeat(201)] }] }))
        .status,
    ).toBe(400);
  });

  it("全行・全項目が上限いっぱいの日本語の本文も bodyLimit で断らない", async () => {
    const { app, adminToken } = await createBulkTestApp();
    const fill = (n: number) => "あ".repeat(n);
    const row = {
      name: fill(DOMAIN_LIMITS.name),
      description: fill(DOMAIN_LIMITS.description),
      url: `https://example.com/${"a".repeat(DOMAIN_LIMITS.url - 20)}`,
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      surveyItems: Array.from({ length: DOMAIN_LIMITS.surveyItems }, () =>
        fill(DOMAIN_LIMITS.surveyItemLength),
      ),
    };
    const body = { domains: Array.from({ length: MAX_DOMAIN_IMPORT_ROWS }, () => row) };
    expect(new TextEncoder().encode(JSON.stringify(body)).length).toBeLessThanOrEqual(
      MAX_BULK_BODY_BYTES,
    );
    expect((await post(app, adminToken, body)).status).toBe(201);
  });

  it("バインド数の上限を超える件数もチャンクに分けて登録する", async () => {
    const { app, adminToken, db } = await createBulkTestApp();
    const domains = Array.from({ length: 55 }, (_, i) => ({
      name: `chunk-domain-${i}.com`,
      url: `https://chunk-${i}.com`,
    }));

    const res = await post(app, adminToken, { domains });

    expect(await readJson(res)).toEqual({ created: 55 });
    expect(await db.select().from(domainsTable).all()).toHaveLength(55);
  });
});

describe("chunkByBoundParameters", () => {
  // D1 は 1 ステートメント 100 パラメータまで。行数固定だと実 D1 でだけ失敗する。
  const row = {
    name: "a",
    description: "b",
    url: "c",
    startDate: "d",
    endDate: "e",
    surveyItems: [],
    createdAt: "f",
    deleted: false,
  };

  it("どのチャンクもバインドパラメータ上限を超えない", () => {
    const rows = Array.from({ length: 55 }, () => ({ ...row }));
    const columnsPerRow = Object.keys(row).length;

    const chunks = chunkByBoundParameters(rows);

    expect(chunks.flat()).toHaveLength(55);
    for (const chunk of chunks) {
      expect(chunk.length * columnsPerRow).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMETERS);
    }
    // 8列なら 12 行が上限
    expect(chunks[0]).toHaveLength(12);
  });

  it("列が増えてもチャンクサイズが追従する", () => {
    const wide = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`col${i}`, i]));
    const chunks = chunkByBoundParameters(Array.from({ length: 10 }, () => ({ ...wide })));

    expect(chunks[0]).toHaveLength(4);
  });

  it("行ごとに列数が違っても最大値で見積もる", () => {
    // drizzle は列の和集合で INSERT するため、先頭行だけを見ると上限を超える
    const chunks = chunkByBoundParameters([
      { a: 1 },
      Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`col${i}`, i])),
    ]);

    expect(chunks[0]).toHaveLength(2);
  });

  it("空配列ならチャンクを作らない", () => {
    expect(chunkByBoundParameters([])).toEqual([]);
  });
});
