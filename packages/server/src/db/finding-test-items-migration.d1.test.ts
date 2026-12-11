import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../scripts/measure-d1-usage";

/**
 * 0012 を行のある D1 に適用する。D1 はマイグレーションの中で外部キーを止められないので、
 * findings を作り直すと発生箇所が CASCADE で消える。miniflare の D1 で消えないことを確かめる
 */
describe("0012_finding_test_items（D1）", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: join(import.meta.dirname, "../../wrangler.toml"),
      persist: false,
    });
    const db = proxy.env.DB;
    await applyMigrations(db, (file) => file < "0012");
    const now = "2026-10-01T00:00:00.000Z";
    await db.batch(
      [
        "INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (1, 'd1', '2026-10-01', '2026-10-31', '[]', '2026-10-01'), (2, 'd2', '2026-10-01', '2026-10-31', '[]', '2026-10-01')",
        `INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at) VALUES (1, 1, 'GET', '/a', '[]', '${now}', '${now}'), (2, 1, 'GET', '/b', '[]', '${now}', '${now}'), (3, 2, 'GET', '/a', '[]', '${now}', '${now}')`,
        `INSERT INTO perspectives (id, title, "references", applies_to_methods, created_at, updated_at) VALUES (1, 'p1', '[]', '[]', '${now}', '${now}'), (2, 'p2', '[]', '[]', '${now}', '${now}')`,
        "INSERT INTO domain_roles (id, domain_id, name, created_at, updated_at) VALUES (1, 1, 'admin', '2026-10-01', '2026-10-01')",
        // 11: e1×p1, 12: e2×p1, 13: e1×p2, 14: e3×p1（別のドメイン）
        `INSERT INTO test_items (id, domain_id, endpoint_id, perspective_id, created_at, updated_at) VALUES (11, 1, 1, 1, '${now}', '${now}'), (12, 1, 2, 1, '${now}', '${now}'), (13, 1, 1, 2, '${now}', '${now}'), (14, 2, 3, 1, '${now}', '${now}')`,
        // 101: p1、発生箇所 e1（ロールなし）と e2（ロール付き）/ 102: 診断観点なし / 103: p1、e1 にロールなしの行が2つ
        `INSERT INTO findings (id, title, domain_id, reproduction_steps, "references", created_at, updated_at, perspective_id) VALUES (101, 'f1', 1, '[]', '[]', '${now}', '${now}', 1), (102, 'f2', 1, '[]', '[]', '${now}', '${now}', NULL), (103, 'f3', 1, '[]', '[]', '${now}', '${now}', 1)`,
        "INSERT INTO finding_locations (finding_id, endpoint_id, parameter, sort_order, role_id) VALUES (101, 1, '', 0, NULL), (101, 2, '', 1, 1), (102, 1, '', 0, NULL), (103, 1, 'q', 0, NULL), (103, 1, '', 1, NULL)",
      ].map((statement) => db.prepare(statement)),
    );
    await applyMigrations(db, (file) => file >= "0012");
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("ロールの無い発生箇所と診断観点で紐づいていた診断項目を移し、認可のセルだけの紐づけは移さない", async () => {
    const { results } = await proxy.env.DB.prepare(
      "SELECT finding_id, test_item_id FROM finding_test_items ORDER BY finding_id, test_item_id",
    ).all();
    expect(results).toEqual([
      { finding_id: 101, test_item_id: 11 },
      { finding_id: 103, test_item_id: 11 },
    ]);
  });

  it("Finding と発生箇所を消さない", async () => {
    const count = async (table: string) =>
      (await proxy.env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())?.n;
    expect(await count("findings")).toBe(3);
    expect(await count("finding_locations")).toBe(5);
  });
});
