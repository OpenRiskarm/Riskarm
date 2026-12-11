import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { D1_MAX_STATEMENT_BYTES, splitForD1 } from "../../scripts/d1-statements";

const MIGRATIONS_DIR = join(import.meta.dirname, "migrations");
const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".sql"));

describe("マイグレーションの SQL", () => {
  // wrangler d1 migrations apply は自前の分割で文に分けて D1 へ送る。分割を誤ると後ろの文が 1 文にまとまり、上限を超えて適用が止まる
  it.each(files)("%s は wrangler の分割で、どの文も D1 の 1 文の上限以下になる", (file) => {
    const statements = splitForD1(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    for (const statement of statements) {
      expect(Buffer.byteLength(statement), statement.slice(0, 120)).toBeLessThanOrEqual(
        D1_MAX_STATEMENT_BYTES,
      );
    }
  });
});
