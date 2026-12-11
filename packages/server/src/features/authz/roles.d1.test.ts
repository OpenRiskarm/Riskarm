import { join } from "node:path";
import { sign } from "hono/jwt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../../scripts/measure-d1-usage";
import app from "../../index";

const JWT_SECRET = "authz-roles-d1-test-secret-0123456789";

/**
 * ロールの復元は、エンドポイントを分割し直す文と D1 の batch で送る。
 * better-sqlite3 のテスト DB と D1 では、制約違反の例外の包まれ方が違うので、miniflare の D1 で確かめる
 */
describe("ロールの復元（D1）", () => {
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
        "INSERT INTO users (id, username, password_hash, is_admin) VALUES (1, 'admin', 'x', 1)",
        `INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (1, 'Domain', '2026-10-01', '2026-10-31', '[]', '${now}')`,
        `INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at) VALUES (1, 1, 'GET', '/a', '[]', '${now}', '${now}')`,
        `INSERT INTO domain_roles (id, domain_id, name, deleted, deleted_at, created_at, updated_at) VALUES (1, 1, '一般', 1, '${now}', '${now}', '${now}'), (2, 1, '一般', 0, NULL, '${now}', '${now}'), (3, 1, '旧', 1, '${now}', '${now}', '${now}')`,
        `INSERT INTO findings (id, title, domain_id, reproduction_steps, "references", created_at, updated_at) VALUES (10, 'f', 1, '[]', '[]', '${now}', '${now}')`,
        "INSERT INTO finding_locations (finding_id, endpoint_id, parameter, sort_order, role_id, target) VALUES (10, 1, '', 0, 3, 'OTHER')",
      ].map((statement) => db.prepare(statement)),
    );
    env = {
      DB: db,
      JWT_SECRET,
      ATTACHMENT_SIGNING_KEY: "authz-roles-d1-test-signing-key-0",
    };
    const token = await sign(
      { id: 1, username: "admin", isAdmin: true, exp: Math.floor(Date.now() / 1000) + 3600 },
      JWT_SECRET,
      "HS256",
    );
    headers = { Authorization: `Bearer ${token}` };
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  const restore = (id: number) =>
    app.request(`/api/authz/roles/${id}/restore`, { method: "PUT", headers }, env);

  it("同じ名前の有効なロールがあれば 409", async () => {
    expect((await restore(1)).status).toBe(409);
  });

  it("他の利用者のデータに紐づくロールを復元すると、エンドポイントを分割し直す", async () => {
    expect((await restore(3)).status).toBe(200);
    const { results } = await proxy.env.DB.prepare(
      "SELECT endpoint_id FROM authz_split_endpoints",
    ).all();
    expect(results).toEqual([{ endpoint_id: 1 }]);
  });
});
