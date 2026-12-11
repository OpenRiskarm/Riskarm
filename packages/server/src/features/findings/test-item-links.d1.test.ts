import { join } from "node:path";
import { FINDING_FLOW_NOT_FOUND, FINDING_TEST_ITEM_NOT_FOUND } from "@riskarm/shared";
import { sign } from "hono/jwt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../../scripts/measure-d1-usage";
import app from "../../index";
import { readJson } from "../../test/create-test-app";

const JWT_SECRET = "finding-links-d1-test-secret-0123456789";

/**
 * miniflare の D1 で確かめる。better-sqlite3 のテスト DB には batch が無く、
 * 紐づけの制約違反で Finding の作成まで巻き戻ることを確かめられないため。
 */
describe("Finding の診断項目の紐づけ（D1）", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let env: Record<string, unknown>;
  let headers: Record<string, string>;

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: join(import.meta.dirname, "../../../wrangler.toml"),
      persist: false,
    });
    const db = proxy.env.DB;
    await applyMigrations(db);
    const now = "2026-10-01T00:00:00.000Z";
    await db.batch(
      [
        "INSERT INTO users (id, username, password_hash, is_admin) VALUES (1, 'engineer', 'x', 0)",
        `INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (1, 'Domain', '2026-10-01', '2026-10-31', '[]', '${now}')`,
        `INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at) VALUES (1, 1, 'GET', '/a', '[]', '${now}', '${now}')`,
        `INSERT INTO perspectives (id, title, "references", applies_to_methods, created_at, updated_at) VALUES (1, 'p1', '[]', '[]', '${now}', '${now}')`,
        `INSERT INTO test_items (id, domain_id, endpoint_id, perspective_id, created_at, updated_at) VALUES (11, 1, 1, 1, '${now}', '${now}')`,
        `INSERT INTO flows (id, domain_id, name, created_at, updated_at) VALUES (1, 1, '購入', '${now}', '${now}')`,
        `INSERT INTO flows (id, domain_id, name, created_at, updated_at) VALUES (2, 1, '再設定', '${now}', '${now}')`,
      ].map((statement) => db.prepare(statement)),
    );
    // 確かめた後、batch の直前に診断項目と遷移フローを削除する
    const deletingBeforeBatch = new Proxy(db, {
      get(target, property) {
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            await target.batch([
              target.prepare("UPDATE test_items SET deleted = 1 WHERE id = 11"),
              target.prepare("UPDATE flows SET deleted = 1 WHERE id = 1"),
            ]);
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    env = {
      DB: deletingBeforeBatch,
      JWT_SECRET,
      ATTACHMENT_SIGNING_KEY: "finding-links-d1-test-signing-key-0",
    };
    const token = await sign(
      { id: 1, username: "engineer", isAdmin: false, exp: Math.floor(Date.now() / 1000) + 3600 },
      JWT_SECRET,
      "HS256",
    );
    headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  const count = async (table: string) =>
    (await proxy.env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())?.n;

  it("保存の途中で診断項目が削除されると 400 で、Finding と発生箇所を作らない", async () => {
    const res = await app.request(
      "/api/domains/1/findings",
      { method: "POST", headers, body: JSON.stringify({ title: "a", testItemIds: [11] }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(await readJson(res)).toEqual({
      error: FINDING_TEST_ITEM_NOT_FOUND,
      testItemIds: [11],
    });
    expect(await count("findings")).toBe(0);
    expect(await count("finding_locations")).toBe(0);
  });

  it("保存の途中で遷移フローが削除されると 400 で、Finding を作らない", async () => {
    await proxy.env.DB.prepare("UPDATE flows SET deleted = 0 WHERE id = 1").run();
    const res = await app.request(
      "/api/domains/1/findings",
      { method: "POST", headers, body: JSON.stringify({ title: "a", flowIds: [1] }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(await readJson(res)).toEqual({ error: FINDING_FLOW_NOT_FOUND, flowIds: [1] });
    expect(await count("findings")).toBe(0);
    expect(await count("finding_flows")).toBe(0);
  });

  it("更新の途中で遷移フローが削除されると 400 で、今の紐づけを保つ", async () => {
    const created = await readJson(
      await app.request(
        "/api/domains/1/findings",
        { method: "POST", headers, body: JSON.stringify({ title: "a", flowIds: [2] }) },
        env,
      ),
    );
    await proxy.env.DB.prepare("UPDATE flows SET deleted = 0 WHERE id = 1").run();
    const res = await app.request(
      `/api/findings/${created.id}`,
      { method: "PUT", headers, body: JSON.stringify({ flowIds: [2, 1], version: 1 }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(await readJson(res)).toEqual({ error: FINDING_FLOW_NOT_FOUND, flowIds: [1] });
    const got = await readJson(await app.request(`/api/findings/${created.id}`, { headers }, env));
    expect(got.flows.map((flow: { id: number }) => flow.id)).toEqual([2]);
    expect(got.version).toBe(1);
  });
});
