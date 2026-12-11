import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../scripts/measure-d1-usage";

/**
 * 0018 を行のある D1 に適用する。D1 はマイグレーションの中で外部キーを止められないので、
 * test_items を作り直すと finding_test_items が CASCADE で消える。miniflare の D1 で消えないことを確かめる
 */
describe("0018_test_items_flow（D1）", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  const now = "2026-10-01T00:00:00.000Z";

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: join(import.meta.dirname, "../../wrangler.toml"),
      persist: false,
    });
    const db = proxy.env.DB;
    await applyMigrations(db, (file) => file < "0018");
    await db.batch(
      [
        "INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (1, 'd1', '2026-10-01', '2026-10-31', '[]', '2026-10-01')",
        `INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at) VALUES (1, 1, 'GET', '/a', '[]', '${now}', '${now}'), (2, 1, 'GET', '/b', '[]', '${now}', '${now}')`,
        `INSERT INTO perspectives (id, title, "references", applies_to_methods, created_at, updated_at) VALUES (1, 'p1', '[]', '[]', '${now}', '${now}'), (2, 'p2', '[]', '[]', '${now}', '${now}')`,
        `INSERT INTO flows (id, domain_id, name, created_at, updated_at) VALUES (1, 1, 'f', '${now}', '${now}')`,
        `INSERT INTO test_items (id, domain_id, endpoint_id, perspective_id, note, created_at, updated_at) VALUES (11, 1, 1, 1, 'メモ', '${now}', '${now}'), (12, 1, 2, 1, '', '${now}', '${now}'), (13, 1, 1, 2, '', '${now}', '${now}')`,
        `INSERT INTO findings (id, title, domain_id, reproduction_steps, "references", created_at, updated_at) VALUES (101, 'f1', 1, '[]', '[]', '${now}', '${now}'), (102, 'f2', 1, '[]', '[]', '${now}', '${now}')`,
        "INSERT INTO finding_test_items (finding_id, test_item_id) VALUES (101, 11), (101, 12), (102, 13)",
      ].map((statement) => db.prepare(statement)),
    );
    await applyMigrations(db, (file) => file >= "0018");
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("診断項目と Finding との紐づけを消さない", async () => {
    const db = proxy.env.DB;
    const links = await db
      .prepare("SELECT finding_id, test_item_id FROM finding_test_items ORDER BY 1, 2")
      .all();
    expect(links.results).toEqual([
      { finding_id: 101, test_item_id: 11 },
      { finding_id: 101, test_item_id: 12 },
      { finding_id: 102, test_item_id: 13 },
    ]);
    const item = await db
      .prepare("SELECT endpoint_id, flow_id, note FROM test_items WHERE id = 11")
      .first();
    expect(item).toEqual({ endpoint_id: 1, flow_id: null, note: "メモ" });
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  });

  it("索引をそろえ、退避した表を残さない", async () => {
    const { results } = await proxy.env.DB.prepare(
      "SELECT name, tbl_name FROM sqlite_master WHERE type IN ('index', 'table') AND tbl_name IN ('test_items', 'finding_test_items', '__finding_test_items_backup', '__new_test_items') AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all();
    expect(results).toEqual([
      { name: "finding_test_items", tbl_name: "finding_test_items" },
      { name: "finding_test_items_test_item_id_idx", tbl_name: "finding_test_items" },
      { name: "test_items", tbl_name: "test_items" },
      { name: "test_items_assignee_user_id_deleted_idx", tbl_name: "test_items" },
      { name: "test_items_domain_id_deleted_perspective_id_idx", tbl_name: "test_items" },
      { name: "test_items_endpoint_perspective_uq", tbl_name: "test_items" },
      { name: "test_items_flow_perspective_uq", tbl_name: "test_items" },
    ]);
  });

  it("対象ごとの一意索引は部分索引にし、もう一方の対象の項目では書き込まない", async () => {
    const { results } = await proxy.env.DB.prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name LIKE 'test_items_%_perspective_uq' ORDER BY name",
    ).all();
    expect(results).toEqual([
      {
        name: "test_items_endpoint_perspective_uq",
        sql: expect.stringMatching(/WHERE `endpoint_id` IS NOT NULL$/),
      },
      {
        name: "test_items_flow_perspective_uq",
        sql: expect.stringMatching(/WHERE `flow_id` IS NOT NULL$/),
      },
    ]);
  });

  it("エンドポイントと遷移フローのどちらか一方だけを持つ行を受け付け、遷移フローと診断観点の組は一意にする", async () => {
    const db = proxy.env.DB;
    const insert = (endpointId: number | null, flowId: number | null, perspectiveId = 1) =>
      db
        .prepare(
          "INSERT INTO test_items (domain_id, endpoint_id, flow_id, perspective_id, created_at, updated_at) VALUES (1, ?, ?, ?, ?, ?)",
        )
        .bind(endpointId, flowId, perspectiveId, now, now)
        .run();
    await expect(insert(null, null)).rejects.toThrow(/CHECK constraint failed/);
    await expect(insert(2, 1, 2)).rejects.toThrow(/CHECK constraint failed/);
    await insert(null, 1);
    await expect(insert(null, 1)).rejects.toThrow(/UNIQUE constraint failed/);
  });
});
