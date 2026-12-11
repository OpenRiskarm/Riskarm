import { join } from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { applyMigrations } from "../../scripts/measure-d1-usage";
import * as schema from "../db/schema";
import { runBatch } from "./batch";

/**
 * miniflare の D1 で確かめる。better-sqlite3 のテスト DB には batch が無く、順に実行する代わりの処理を通るため。
 */
describe("runBatch（D1）", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: join(import.meta.dirname, "../../wrangler.toml"),
      persist: false,
    });
    await applyMigrations(proxy.env.DB);
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("値を埋め込んだ SQL の文を実行し、後の文は先の文で登録した行を読める", async () => {
    const db = drizzle(proxy.env.DB, { schema });
    const now = new Date().toISOString();
    const [inserted, selected] = await runBatch(db, [
      db.all<{ id: number }>(
        sql`INSERT INTO attributes (name, created_at, updated_at) VALUES (${"batch-a"}, ${now}, ${now}) RETURNING id`,
      ),
      db.all<{ name: string }>(sql`SELECT name FROM attributes WHERE name = ${"batch-a"}`),
    ]);
    expect(inserted).toHaveLength(1);
    expect(selected).toEqual([{ name: "batch-a" }]);
  });
});
