import { severityValues } from "@riskarm/shared";
import { and, asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains } from "../db/schema";
import { createTestDb } from "../test/test-db";
import { caseInsensitive, matchesAny, orderBy, paginate, rankSql, totalCount } from "./list-query";

async function seedDomains(names: string[]) {
  const { db } = createTestDb();
  await db.insert(domains).values(names.map((name) => ({ name })));
  return db;
}

describe("paginate", () => {
  const names = Array.from({ length: 26 }, (_, i) => `domain-${String(i).padStart(2, "0")}`);

  async function listPage(page: number) {
    const db = await seedDomains(names);
    const query = { page, pageSize: 25 };
    return paginate(
      query,
      ({ limit, offset }) =>
        db
          .select({ name: domains.name, total: totalCount })
          .from(domains)
          .orderBy(asc(domains.name))
          .limit(limit)
          .offset(offset),
      () => db.$count(domains),
    );
  }

  it("最終ページは残りの件数だけを返し、総件数を保つ", async () => {
    expect(await listPage(2)).toEqual({
      items: [{ name: "domain-25" }],
      total: 26,
      page: 2,
      pageSize: 25,
    });
  });

  it("範囲外のページでも総件数を返す（空ページから総件数 0 と誤認させない）", async () => {
    expect(await listPage(3)).toEqual({ items: [], total: 26, page: 3, pageSize: 25 });
  });
});

describe("rankSql", () => {
  it("値配列の順に並べ、配列に無い値は末尾に置く", async () => {
    const db = await seedDomains(["その他", "低", "未知", "重大", "中"]);
    const rows = await db
      .select({ name: domains.name })
      .from(domains)
      .orderBy(orderBy(rankSql(domains.name, severityValues), "asc"));
    expect(rows.map((r) => r.name)).toEqual(["重大", "中", "低", "その他", "未知"]);
  });

  it("値に含まれる引用符でも SQL が壊れない", async () => {
    const db = await seedDomains(["b", "a'b"]);
    const rows = await db
      .select({ name: domains.name })
      .from(domains)
      .orderBy(rankSql(domains.name, ["a'b", "b"]));
    expect(rows.map((r) => r.name)).toEqual(["a'b", "b"]);
  });
});

describe("caseInsensitive / matchesAny", () => {
  it("大文字小文字を区別せずに並べる", async () => {
    const db = await seedDomains(["b", "A", "a2", "C"]);
    const rows = await db
      .select({ name: domains.name })
      .from(domains)
      .orderBy(orderBy(caseInsensitive(domains.name), "desc"));
    expect(rows.map((r) => r.name)).toEqual(["C", "b", "a2", "A"]);
  });

  it.each(["asc", "desc"] as const)("NULL は %s でも末尾に置く", async (order) => {
    const db = await seedDomains(["a", "b"]);
    await db.insert(domains).values({ name: "null", deletedAt: null });
    await db.update(domains).set({ deletedAt: "2026-01-01" }).where(eq(domains.name, "a"));
    await db.update(domains).set({ deletedAt: "2026-01-02" }).where(eq(domains.name, "b"));
    const rows = await db
      .select({ name: domains.name })
      .from(domains)
      .orderBy(orderBy(domains.deletedAt, order));
    expect(rows.map((r) => r.name).at(-1)).toBe("null");
  });

  it("% と _ を文字として扱う部分一致で検索する", async () => {
    const db = await seedDomains(["100%", "1000", "a_b", "axb"]);
    const find = (q: string) =>
      db
        .select({ name: domains.name })
        .from(domains)
        .where(and(eq(domains.deleted, false), matchesAny(q, [domains.name, domains.description])))
        .orderBy(asc(domains.id));

    expect((await find("0%")).map((r) => r.name)).toEqual(["100%"]);
    expect((await find("a_")).map((r) => r.name)).toEqual(["a_b"]);
    expect(await find("")).toHaveLength(4);
  });

  it("英字の大文字・小文字を区別せず、D1 の LIKE の上限（50 バイト）を超える長さの語でも検索できる", async () => {
    const long = "{機能名}におけるアクセス制御の不備";
    const db = await seedDomains(["axb", "AXB 2", long, "アクセス"]);
    const find = (q: string) =>
      db
        .select({ name: domains.name })
        .from(domains)
        .where(and(eq(domains.deleted, false), matchesAny(q, [domains.name])))
        .orderBy(asc(domains.id));

    expect((await find("aXb")).map((r) => r.name)).toEqual(["axb", "AXB 2"]);
    expect((await find(long)).map((r) => r.name)).toEqual([long]);
    // D1 は LIKE のパターンを 50 バイトまでに制限するため、LIKE を使わない
    expect(
      db
        .select()
        .from(domains)
        .where(matchesAny(long, [domains.name]))
        .toSQL().sql,
    ).not.toMatch(/ LIKE /);
  });
});
