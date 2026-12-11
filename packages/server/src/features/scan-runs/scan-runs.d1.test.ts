import { join } from "node:path";
import { sign } from "hono/jwt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../../scripts/measure-d1-usage";
import app from "../../index";
import { readJson } from "../../test/create-test-app";

const JWT_SECRET = "scan-runs-d1-test-secret-0123456789";

/**
 * miniflare の D1 で確かめる。better-sqlite3 のテスト DB には batch が無く、
 * D1 の batch だけで起こる結果の読み違い（JOIN した表の同名の列の上書き）を検出できないため。
 */
describe("スキャン記録（D1）", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let env: Record<string, unknown>;
  let headers: Record<string, string>;

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      // vitest はリポジトリのルートで動くので、server の wrangler.toml を明示する
      configPath: join(import.meta.dirname, "../../../wrangler.toml"),
      persist: false,
    });
    await applyMigrations(proxy.env.DB);
    await proxy.env.DB.batch([
      proxy.env.DB.prepare(
        "INSERT INTO users (id, username, password_hash, is_admin) VALUES (1, 'admin', 'x', 1), (2, 'engineer', 'x', 0)",
      ),
      proxy.env.DB.prepare(
        "INSERT INTO domains (id, name, url, start_date, end_date, survey_items, created_at) VALUES (1, 'Domain', 'https://example.com', '2026-10-01', '2026-10-31', '[]', '2026-10-01T00:00:00.000Z')",
      ),
      proxy.env.DB.prepare(
        "INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at) VALUES (1, 1, 'GET', '/a', '[]', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')",
      ),
    ]);
    env = {
      DB: proxy.env.DB,
      JWT_SECRET,
      ATTACHMENT_SIGNING_KEY: "scan-runs-d1-test-signing-key-0123",
    };
    const token = await sign(
      { id: 2, username: "engineer", isAdmin: false, exp: Math.floor(Date.now() / 1000) + 3600 },
      JWT_SECRET,
      "HS256",
    );
    headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("作成と一覧の応答で、記録・作成者・対象エンドポイントを取り違えない", async () => {
    const create = (tool: string, endpointIds: number[]) =>
      app.request(
        "/api/domains/1/scan-runs",
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            tool,
            executedAt: `2026-10-0${endpointIds.length + 1}T00:00:00.000Z`,
            endpointIds,
          }),
        },
        env,
      );
    const first = await readJson(await create("semgrep", []));
    const second = await readJson(await create("nuclei", [1]));
    expect(second).toMatchObject({
      id: first.id + 1,
      tool: "nuclei",
      createdBy: { id: 2, username: "engineer" },
      endpoints: [{ id: 1, label: "GET https://example.com/a", deleted: false }],
    });

    const list = await readJson(await app.request("/api/domains/1/scan-runs", { headers }, env));
    expect(
      list.map((run: { id: number; tool: string; createdBy: unknown }) => [
        run.id,
        run.tool,
        run.createdBy,
      ]),
    ).toEqual([
      [second.id, "nuclei", { id: 2, username: "engineer" }],
      [first.id, "semgrep", { id: 2, username: "engineer" }],
    ]);
  });
});
