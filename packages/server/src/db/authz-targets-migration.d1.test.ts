import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../scripts/measure-d1-usage";

/** 0016 は authz_cells を作り直す。行のある D1 に適用して、セルと発生箇所が残ることを確かめる */
describe("0016_authz_targets（D1）", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: join(import.meta.dirname, "../../wrangler.toml"),
      persist: false,
    });
    const db = proxy.env.DB;
    await applyMigrations(db, (file) => file < "0016");
    const now = "2026-10-01T00:00:00.000Z";
    await db.batch(
      [
        "INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (1, 'd1', '2026-10-01', '2026-10-31', '[]', '2026-10-01')",
        `INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at) VALUES (1, 1, 'GET', '/a', '[]', '${now}', '${now}'), (2, 1, 'GET', '/b', '[]', '${now}', '${now}')`,
        "INSERT INTO domain_roles (id, domain_id, name, created_at, updated_at) VALUES (1, 1, 'admin', '2026-10-01', '2026-10-01')",
        `INSERT INTO authz_cells (endpoint_id, role_id, expected, actual, note, updated_at) VALUES (1, 1, 'DENY', 'ALLOW', 'memo', '${now}'), (2, 1, NULL, 'UNVERIFIED', '', '${now}')`,
        `INSERT INTO findings (id, title, domain_id, reproduction_steps, "references", created_at, updated_at) VALUES (101, 'f1', 1, '[]', '[]', '${now}', '${now}')`,
        "INSERT INTO finding_locations (finding_id, endpoint_id, parameter, sort_order, role_id) VALUES (101, 1, '', 0, 1), (101, 2, '', 1, NULL)",
      ].map((statement) => db.prepare(statement)),
    );
    await applyMigrations(db, (file) => file >= "0016");
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("既存のセルを自分のデータのセルとして残す", async () => {
    const { results } = await proxy.env.DB.prepare(
      "SELECT endpoint_id, role_id, target, expected, actual, note FROM authz_cells ORDER BY endpoint_id",
    ).all();
    expect(results).toEqual([
      {
        endpoint_id: 1,
        role_id: 1,
        target: "OWN",
        expected: "DENY",
        actual: "ALLOW",
        note: "memo",
      },
      {
        endpoint_id: 2,
        role_id: 1,
        target: "OWN",
        expected: null,
        actual: "UNVERIFIED",
        note: "",
      },
    ]);
  });

  it("発生箇所を消さない", async () => {
    const { results } = await proxy.env.DB.prepare(
      "SELECT endpoint_id, role_id, target FROM finding_locations ORDER BY sort_order",
    ).all();
    expect(results).toEqual([
      { endpoint_id: 1, role_id: 1, target: "OWN" },
      { endpoint_id: 2, role_id: null, target: "OWN" },
    ]);
  });
});
