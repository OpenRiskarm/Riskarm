import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../../scripts/measure-d1-usage";
import * as schema from "../../db/schema";
import { findings, revisions } from "../../db/schema";
import { runBatch } from "../../shared/batch";
import { FULL_REVISION_INTERVAL, recordRevision } from "./record";

const NOW = "2026-11-01T00:00:00.000Z";

/**
 * miniflare の D1 で確かめる。better-sqlite3 のテスト DB は SQLite のバージョンが違い、batch も 1 文ずつ実行するため。
 */
describe("更新履歴の記録（D1）", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: join(import.meta.dirname, "../../../wrangler.toml"),
      persist: false,
    });
    await applyMigrations(proxy.env.DB);
    await proxy.env.DB.batch(
      [
        "INSERT INTO users (id, username, password_hash, is_admin) VALUES (1, 'engineer', 'x', 0)",
        `INSERT INTO domains (id, name, start_date, end_date, survey_items, created_at) VALUES (1, 'Domain', '2026-10-01', '2026-10-31', '[]', '${NOW}')`,
        `INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at) VALUES (1, 1, 'GET', '/a', '[]', '${NOW}', '${NOW}')`,
        `INSERT INTO findings (id, title, domain_id, reproduction_steps, "references", created_at, updated_at, version) VALUES (1, 'F', 1, '[""]', '[]', '${NOW}', '${NOW}', ${FULL_REVISION_INTERVAL})`,
        "INSERT INTO finding_locations (finding_id, endpoint_id, parameter, sort_order) VALUES (1, 1, 'q', 0)",
      ].map((statement) => proxy.env.DB.prepare(statement)),
    );
    db = drizzle(proxy.env.DB, { schema });
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  const record = (next: Record<string, unknown>) =>
    recordRevision(db, {
      entity: "finding",
      where: eq(findings.id, 1),
      next,
      userId: 1,
      now: NOW,
    });

  it("後の文が失敗すると、残したバージョンも取り消す", async () => {
    await expect(
      runBatch(db, [
        record({ title: "G" }),
        db.run(sql`INSERT INTO findings (id, title, domain_id) VALUES (1, 'dup', 1)`),
      ]),
    ).rejects.toThrow();

    expect(await db.select().from(revisions)).toEqual([]);
  });

  it("全項目のバージョンで、紐づけを入れ子の JSON として残す", async () => {
    await runBatch(db, [
      record({ title: "G" }),
      db
        .update(findings)
        .set({ title: "G", version: sql`${findings.version} + 1` })
        .where(eq(findings.id, 1)),
    ]);

    const [row] = await db.select().from(revisions);
    expect(row).toMatchObject({
      version: FULL_REVISION_INTERVAL,
      full: true,
      changedFields: ["title"],
    });
    expect(row?.data).toMatchObject({
      title: "F",
      notFound: false,
      reproductionSteps: [""],
      locations: [{ endpointId: 1, parameter: "q", roleId: null, target: "OWN" }],
      testItemIds: [],
      flowIds: [],
    });
  });
});
