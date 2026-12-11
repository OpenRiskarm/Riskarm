import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  domains,
  endpoints,
  scanRunEndpoints,
  scanRunFiles,
  scanRuns,
  users,
} from "../../db/schema";
import { MemoryStorageAdapter } from "../../shared/storage/adapter";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { MEMBER, seedUsers } from "../../test/seed";
import { domains as domainsRouter } from "../domains";
import { scanRuns as scanRunsRouter } from "./index";

const OTHER = { id: 2, username: "other", isAdmin: false };
const ADMIN = { id: 3, username: "admin1", isAdmin: true };

const EXECUTED_AT = "2026-10-01T10:00:00.000Z";

async function setup() {
  const storage = new MemoryStorageAdapter();
  const { app, db } = createTestApp({
    routes: { "/api/domains": domainsRouter, "/api/scan-runs": scanRunsRouter },
    storage,
  });
  await seedUsers(db, [MEMBER, OTHER, ADMIN]);
  await db.insert(domains).values([
    { id: 1, name: "対象", url: "https://example.com" },
    { id: 2, name: "別の対象", url: "https://other.example.com" },
    { id: 3, name: "削除済み", deleted: true, deletedAt: "2026-01-01T00:00:00.000Z" },
  ]);
  await db.insert(endpoints).values([
    { id: 1, domainId: 1, method: "POST", path: "/login" },
    { id: 2, domainId: 1, method: "GET", path: "/search" },
    { id: 3, domainId: 1, method: "GET", path: "/old", deleted: true, deletedAt: EXECUTED_AT },
    { id: 4, domainId: 2, method: "GET", path: "/" },
  ]);

  const member = { Authorization: await getAuthHeader(MEMBER) };
  const other = { Authorization: await getAuthHeader(OTHER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const create = (body: Record<string, unknown>, headers = member, domainId = 1) =>
    send("POST", `/api/domains/${domainId}/scan-runs`, headers, {
      tool: "nuclei",
      executedAt: EXECUTED_AT,
      ...body,
    });
  // app.request は Content-Length を自動で付けないので、テストで明示する
  const upload = (runId: number, name: string, content: string, headers = member) => {
    const bytes = new TextEncoder().encode(content);
    return app.request(`/api/scan-runs/${runId}/files?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "Content-Length": String(bytes.byteLength),
      },
      body: bytes,
    });
  };
  return { app, db, storage, member, other, admin, send, create, upload };
}

describe("POST /api/domains/:domainId/scan-runs", () => {
  it("作成者と対象エンドポイントを含めて返す", async () => {
    const { create } = await setup();
    const res = await create({ command: "nuclei -u https://example.com", endpointIds: [2, 1] });
    expect(res.status).toBe(201);
    const body = await readJson(res);
    expect(body).toMatchObject({
      domainId: 1,
      tool: "nuclei",
      command: "nuclei -u https://example.com",
      executedAt: EXECUTED_AT,
      createdBy: { id: 1, username: "member" },
      version: 1,
      files: [],
    });
    expect(body.endpoints).toEqual([
      { id: 1, label: "POST https://example.com/login", deleted: false },
      { id: 2, label: "GET https://example.com/search", deleted: false },
    ]);
  });

  it("別のドメインのエンドポイントと削除済みのエンドポイントは指定できない", async () => {
    const { create } = await setup();
    expect((await create({ endpointIds: [4] })).status).toBe(400);
    expect((await create({ endpointIds: [3] })).status).toBe(400);
  });

  it("削除済みのドメインには作成できない", async () => {
    const { create, admin } = await setup();
    expect((await create({}, admin, 3)).status).toBe(404);
  });

  it("メモの署名付き URL は署名を除いて保存する", async () => {
    const { create, db } = await setup();
    const image = "/api/attachments/0b6a2b3c-1d2e-4f50-8a9b-0c1d2e3f4a5b.png";
    const res = await create({ note: `![](${image}?exp=9999999999&sig=${"a".repeat(43)})` });
    const { id } = await readJson(res);
    const [row] = await db.select().from(scanRuns).where(eq(scanRuns.id, id));
    expect(row.note).toBe(`![](${image})`);
  });
});

describe("GET /api/domains/:domainId/scan-runs", () => {
  it("実行日時の新しい順に返し、endpointId で対象エンドポイントを指定できる", async () => {
    const { app, create, member } = await setup();
    await create({ tool: "semgrep", executedAt: "2026-09-01T00:00:00.000Z" });
    await create({ tool: "burp", endpointIds: [1] });
    await create({ tool: "ffuf", executedAt: "2026-10-02T00:00:00.000Z", endpointIds: [1, 2] });

    const all = await readJson(await app.request("/api/domains/1/scan-runs", { headers: member }));
    expect(all.map((run: { tool: string }) => run.tool)).toEqual(["ffuf", "burp", "semgrep"]);

    const filtered = await readJson(
      await app.request("/api/domains/1/scan-runs?endpointId=1", { headers: member }),
    );
    expect(filtered.map((run: { tool: string }) => run.tool)).toEqual(["ffuf", "burp"]);
    expect(filtered[0].endpoints.map((e: { id: number }) => e.id)).toEqual([1, 2]);
  });

  it("時差付きの実行日時も UTC に揃えて保存し、時刻の順に並べる", async () => {
    const { app, create, member } = await setup();
    await create({ tool: "older", executedAt: "2026-10-01T10:00:00+09:00" });
    await create({ tool: "newer", executedAt: "2026-10-01T05:00:00Z" });
    const list = await readJson(await app.request("/api/domains/1/scan-runs", { headers: member }));
    expect(
      list.map((run: { tool: string; executedAt: string }) => [run.tool, run.executedAt]),
    ).toEqual([
      ["newer", "2026-10-01T05:00:00.000Z"],
      ["older", "2026-10-01T01:00:00.000Z"],
    ]);
  });

  it("削除済みのドメインは一般ユーザーには 404", async () => {
    const { app, member, admin } = await setup();
    expect((await app.request("/api/domains/3/scan-runs", { headers: member })).status).toBe(404);
    expect((await app.request("/api/domains/3/scan-runs", { headers: admin })).status).toBe(200);
  });
});

describe("GET /api/scan-runs/tools", () => {
  it("削除済みでないドメインのツール名を重複なしで返す", async () => {
    const { app, create, member, db } = await setup();
    await create({ tool: "nuclei" });
    await create({ tool: "nuclei" }, member, 2);
    await create({ tool: "Burp Suite" }, member, 2);
    await db
      .insert(scanRuns)
      .values({ domainId: 3, tool: "deleted-only", executedAt: EXECUTED_AT });
    const res = await app.request("/api/scan-runs/tools", { headers: member });
    expect(await readJson(res)).toEqual(["Burp Suite", "nuclei"]);
  });
});

describe("GET /api/scan-runs/:id", () => {
  it("1件を対象エンドポイント付きで返し、削除済みのドメインの記録は一般ユーザーには 404", async () => {
    const { create, send, member, admin, db } = await setup();
    const { id } = await readJson(await create({ endpointIds: [1] }));

    const res = await send("GET", `/api/scan-runs/${id}`, member);
    expect(res.status).toBe(200);
    expect(await readJson(res)).toMatchObject({
      id,
      domainId: 1,
      tool: "nuclei",
      endpoints: [{ id: 1, label: "POST https://example.com/login", deleted: false }],
    });

    await db.update(domains).set({ deleted: true }).where(eq(domains.id, 1));
    expect((await send("GET", `/api/scan-runs/${id}`, member)).status).toBe(404);
    expect((await send("GET", `/api/scan-runs/${id}`, admin)).status).toBe(200);
    expect((await send("GET", "/api/scan-runs/999", admin)).status).toBe(404);
  });
});

describe("PUT /api/scan-runs/:id", () => {
  it("version が一致すれば更新し、一致しなければ 409", async () => {
    const { create, send, member } = await setup();
    const { id } = await readJson(await create({ endpointIds: [1] }));
    const input = { tool: "nuclei", executedAt: EXECUTED_AT, endpointIds: [2], version: 1 };

    const res = await send("PUT", `/api/scan-runs/${id}`, member, input);
    expect(res.status).toBe(200);
    const body = await readJson(res);
    expect(body.version).toBe(2);
    expect(body.endpoints.map((e: { id: number }) => e.id)).toEqual([2]);

    const conflict = await send("PUT", `/api/scan-runs/${id}`, member, {
      ...input,
      endpointIds: [1],
    });
    expect(conflict.status).toBe(409);
  });

  it("version が一致しない更新は対象エンドポイントも変えない", async () => {
    const { create, send, member, db } = await setup();
    const { id } = await readJson(await create({ endpointIds: [1] }));
    await send("PUT", `/api/scan-runs/${id}`, member, {
      tool: "nuclei",
      executedAt: EXECUTED_AT,
      endpointIds: [2],
      version: 5,
    });
    const rows = await db.select().from(scanRunEndpoints).where(eq(scanRunEndpoints.scanRunId, id));
    expect(rows.map((row) => row.endpointId)).toEqual([1]);
  });

  it("紐付け済みのエンドポイントが削除された後も更新できる", async () => {
    const { create, send, member, db } = await setup();
    const { id } = await readJson(await create({ endpointIds: [1] }));
    await db.update(endpoints).set({ deleted: true }).where(eq(endpoints.id, 1));

    const res = await send("PUT", `/api/scan-runs/${id}`, member, {
      tool: "nuclei v3",
      executedAt: EXECUTED_AT,
      endpointIds: [1],
      version: 1,
    });
    expect(res.status).toBe(200);
    expect((await readJson(res)).endpoints).toEqual([
      { id: 1, label: "POST https://example.com/login", deleted: true },
    ]);
  });

  it("削除済みのドメインの記録は一般ユーザーには 404", async () => {
    const { create, send, member, db } = await setup();
    const { id } = await readJson(await create({}));
    await db.update(domains).set({ deleted: true }).where(eq(domains.id, 1));
    const res = await send("PUT", `/api/scan-runs/${id}`, member, {
      tool: "nuclei",
      executedAt: EXECUTED_AT,
      version: 1,
    });
    expect(res.status).toBe(404);
  });
});

describe("ファイル", () => {
  it("アップロードしたファイルを attachment としてダウンロードできる", async () => {
    const { app, create, upload, member } = await setup();
    const { id } = await readJson(await create({}));

    const res = await upload(id, "結果 1.json", '{"ok":true}');
    expect(res.status).toBe(201);
    const file = await readJson(res);
    expect(file).toMatchObject({ filename: "結果 1.json", size: 11 });

    const download = await app.request(`/api/scan-runs/${id}/files/${file.id}`, {
      headers: member,
    });
    expect(download.status).toBe(200);
    expect(await download.text()).toBe('{"ok":true}');
    expect(download.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(download.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(download.headers.get("Content-Disposition")).toBe(
      `attachment; filename="__ 1.json"; filename*=UTF-8''${encodeURIComponent("結果 1.json")}`,
    );

    const list = await readJson(await app.request("/api/domains/1/scan-runs", { headers: member }));
    expect(list[0].files.map((f: { id: number }) => f.id)).toEqual([file.id]);
  });

  it("Content-Length がなければ 411、上限を超えれば 413、不正なファイル名は 400", async () => {
    const { app, create, upload, member } = await setup();
    const { id } = await readJson(await create({}));

    const withoutLength = await app.request(`/api/scan-runs/${id}/files?name=a.txt`, {
      method: "POST",
      headers: member,
      body: "abc",
    });
    expect(withoutLength.status).toBe(411);

    const tooLarge = await app.request(`/api/scan-runs/${id}/files?name=a.txt`, {
      method: "POST",
      headers: { ...member, "Content-Length": String(90 * 1024 * 1024 + 1) },
      body: "abc",
    });
    expect(tooLarge.status).toBe(413);

    expect((await upload(id, "a\nb.txt", "abc")).status).toBe(400);
    expect((await upload(id, "../a.txt", "abc")).status).toBe(400);
    expect((await upload(id, "a\u202Etxt.exe", "abc")).status).toBe(400);
  });

  it("削除済みのドメインのファイルは一般ユーザーにはダウンロードさせない", async () => {
    const { app, create, upload, member, admin, db } = await setup();
    const { id } = await readJson(await create({}));
    const file = await readJson(await upload(id, "a.txt", "abc"));
    await db.update(domains).set({ deleted: true }).where(eq(domains.id, 1));

    const path = `/api/scan-runs/${id}/files/${file.id}`;
    expect((await app.request(path, { headers: member })).status).toBe(404);
    expect((await app.request(path, { headers: admin })).status).toBe(200);
  });

  it("別の記録のファイル ID ではダウンロードできない", async () => {
    const { app, create, upload, member } = await setup();
    const first = await readJson(await create({}));
    const second = await readJson(await create({}));
    const file = await readJson(await upload(first.id, "a.txt", "abc"));
    const res = await app.request(`/api/scan-runs/${second.id}/files/${file.id}`, {
      headers: member,
    });
    expect(res.status).toBe(404);
  });

  it("ファイルを削除すると R2 のオブジェクトも削除する", async () => {
    const { app, create, upload, member, other, db, storage } = await setup();
    const { id } = await readJson(await create({}));
    const file = await readJson(await upload(id, "a.txt", "abc"));
    const [row] = await db.select().from(scanRunFiles).where(eq(scanRunFiles.id, file.id));

    const path = `/api/scan-runs/${id}/files/${file.id}`;
    expect((await app.request(path, { method: "DELETE", headers: other })).status).toBe(403);
    expect((await app.request(path, { method: "DELETE", headers: member })).status).toBe(200);
    expect(await storage.get(row.storageKey)).toBeNull();
  });

  it("作成者や添付した人を削除しても、記録とファイルは残す", async () => {
    const { create, upload, other, db } = await setup();
    const { id } = await readJson(await create({}, other));
    await upload(id, "a.txt", "abc", other);
    await db.delete(users).where(eq(users.id, OTHER.id));
    const [run] = await db.select().from(scanRuns);
    const [file] = await db.select().from(scanRunFiles);
    expect(run.createdByUserId).toBeNull();
    expect(file.uploadedByUserId).toBeNull();
  });

  it("記録の作成者でなくても、自分が添付したファイルは削除できる", async () => {
    const { app, create, upload, other } = await setup();
    const { id } = await readJson(await create({}));
    const file = await readJson(await upload(id, "a.txt", "abc", other));
    expect(file.uploadedByUserId).toBe(OTHER.id);
    const res = await app.request(`/api/scan-runs/${id}/files/${file.id}`, {
      method: "DELETE",
      headers: other,
    });
    expect(res.status).toBe(200);
  });
});

describe("DELETE /api/scan-runs/:id", () => {
  it("作成者と管理者だけが削除でき、ファイルも削除する", async () => {
    const { app, create, upload, member, other, admin, db, storage } = await setup();
    const first = await readJson(await create({ endpointIds: [1] }));
    const second = await readJson(await create({}));
    await upload(first.id, "a.txt", "abc");
    const [file] = await db.select().from(scanRunFiles);

    const remove = (id: number, headers: Record<string, string>) =>
      app.request(`/api/scan-runs/${id}`, { method: "DELETE", headers });
    expect((await remove(first.id, other)).status).toBe(403);
    expect((await remove(first.id, member)).status).toBe(200);
    expect((await remove(second.id, admin)).status).toBe(200);

    expect(await db.select().from(scanRuns)).toEqual([]);
    expect(await db.select().from(scanRunEndpoints)).toEqual([]);
    expect(await storage.get(file.storageKey)).toBeNull();
  });
});

describe("POST /api/scan-runs/bulk/delete", () => {
  /**
   * 1: MEMBER の記録、2: OTHER の記録、3: 作成者が削除された記録、
   * 4: 削除済みのドメインの MEMBER の記録。どれもファイルを 1 件持つ
   */
  async function setupRuns() {
    const context = await setup();
    const { db, storage } = context;
    await db.insert(scanRuns).values([
      { id: 1, domainId: 1, tool: "a", executedAt: EXECUTED_AT, createdByUserId: MEMBER.id },
      { id: 2, domainId: 1, tool: "b", executedAt: EXECUTED_AT, createdByUserId: OTHER.id },
      { id: 3, domainId: 1, tool: "c", executedAt: EXECUTED_AT, createdByUserId: null },
      { id: 4, domainId: 3, tool: "d", executedAt: EXECUTED_AT, createdByUserId: MEMBER.id },
    ]);
    for (const id of [1, 2, 3, 4]) {
      await storage.put(`key-${id}`, new Uint8Array([1]), "text/plain");
      await db.insert(scanRunFiles).values({
        scanRunId: id,
        storageKey: `key-${id}`,
        filename: `${id}.txt`,
        size: 1,
        contentType: "text/plain",
      });
    }
    const bulkDelete = async (headers: Record<string, string>, ids: number[]) => {
      const res = await context.send("POST", "/api/scan-runs/bulk/delete", headers, { ids });
      return { status: res.status, body: await readJson(res) };
    };
    const remaining = async () => ({
      runs: (await db.select({ id: scanRuns.id }).from(scanRuns)).map((r) => r.id).sort(),
      files: (await db.select({ id: scanRunFiles.scanRunId }).from(scanRunFiles))
        .map((r) => r.id)
        .sort(),
      stored: await Promise.all(
        [1, 2, 3, 4].map(async (id) => (await storage.get(`key-${id}`)) !== null),
      ),
    });
    return { ...context, bulkDelete, remaining };
  }

  it("管理者以外は、削除されていないドメインの自分が作成した記録だけを、ファイルと保存した中身ごと削除する", async () => {
    const { member, bulkDelete, remaining } = await setupRuns();
    expect(await bulkDelete(member, [1, 2, 3, 4, 999])).toEqual({
      status: 200,
      body: { deletedIds: [1] },
    });
    expect(await remaining()).toEqual({
      runs: [2, 3, 4],
      files: [2, 3, 4],
      stored: [false, true, true, true],
    });
  });

  it("管理者は削除済みのドメインと作成者の無い記録も削除する", async () => {
    const { admin, bulkDelete, remaining } = await setupRuns();
    expect(await bulkDelete(admin, [4, 3, 2])).toEqual({
      status: 200,
      body: { deletedIds: [2, 3, 4] },
    });
    expect(await remaining()).toEqual({
      runs: [1],
      files: [1],
      stored: [true, false, false, false],
    });
  });

  it("件数が範囲外なら 400", async () => {
    const { member, bulkDelete } = await setupRuns();
    expect((await bulkDelete(member, [])).status).toBe(400);
  });
});
