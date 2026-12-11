import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  domains,
  endpoints,
  findingLocations,
  findings,
  findingTemplates,
  revisions,
} from "../../db/schema";
import { runBatch } from "../../shared/batch";
import { asD1Database } from "../../test/create-test-app";
import { MEMBER, seedUsers } from "../../test/seed";
import {
  createTestDb,
  explainQueryPlan,
  type TestDatabase,
  type TestSqlite,
} from "../../test/test-db";
import { loadRevisionItems, loadRevisionSnapshot } from "./load";
import { FULL_REVISION_INTERVAL, MAX_FULL_REVISION_BYTES, recordRevision } from "./record";

const NOW = "2026-11-01T00:00:00.000Z";

let db: TestDatabase;
let sqlite: TestSqlite;

beforeEach(async () => {
  ({ db, sqlite } = createTestDb());
  await seedUsers(db, [MEMBER]);
  await db.insert(findingTemplates).values({ id: 1, title: "XSS", description: "説明 1" });
});

type TemplateValues = Partial<typeof findingTemplates.$inferInsert>;

/** バージョンを残してからテンプレートを更新し、バージョンを上げる（各経路と同じ並び） */
async function updateTemplate(values: TemplateValues) {
  const where = eq(findingTemplates.id, 1);
  await runBatch(asD1Database(db), [
    recordRevision(asD1Database(db), {
      entity: "template",
      where,
      next: values,
      userId: MEMBER.id,
      now: NOW,
    }),
    db
      .update(findingTemplates)
      .set({ ...values, version: sql`${findingTemplates.version} + 1` })
      .where(where),
  ]);
}

const revisionRows = () => db.select().from(revisions).orderBy(revisions.version);

describe("recordRevision", () => {
  it("変わる項目の変更前の値だけを、変更前のバージョンとして残す", async () => {
    await updateTemplate({ title: "XSS（反射型）", description: "説明 1", notFound: false });

    expect(await revisionRows()).toEqual([
      expect.objectContaining({
        entityType: "template",
        entityId: 1,
        version: 1,
        full: false,
        data: { title: "XSS" },
        changedFields: ["title"],
        userId: MEMBER.id,
        createdAt: NOW,
      }),
    ]);
  });

  it("真偽・JSON の列も変更前の値で残し、同じ値なら変わったとみなさない", async () => {
    await updateTemplate({ notFound: true, reproductionSteps: ["a", "b"], attributeIds: [] });

    const [row] = await revisionRows();
    expect(row?.data).toEqual({ notFound: false, reproductionSteps: [""] });
    expect(row?.changedFields).toEqual(["notFound", "reproductionSteps"]);
  });

  it("SQL の式の新しい値とも比べる", async () => {
    await updateTemplate({ attributeIds: sql`json_array(1)` as never });

    const [row] = await revisionRows();
    expect(row?.data).toEqual({ attributeIds: [] });
  });

  it("変わる項目が無くても空の差分を残し、バージョンの番号を途切れさせない", async () => {
    await updateTemplate({ title: "XSS", description: "説明 1" });

    expect(await revisionRows()).toEqual([
      expect.objectContaining({ version: 1, full: false, data: {}, changedFields: [] }),
    ]);
  });

  it(`バージョンが ${FULL_REVISION_INTERVAL} の倍数なら、変わる項目が無くても全項目を残す`, async () => {
    await db
      .update(findingTemplates)
      .set({ version: FULL_REVISION_INTERVAL })
      .where(eq(findingTemplates.id, 1));

    await updateTemplate({ title: "XSS" });

    const [row] = await revisionRows();
    expect(row).toMatchObject({ version: FULL_REVISION_INTERVAL, full: true, changedFields: [] });
    expect(row?.data).toMatchObject({ title: "XSS", description: "説明 1", attributeIds: [] });
  });

  it("全項目の JSON が D1 の文字列の上限を超えうるバージョンは、全項目の JSON を作らずに差分で残し、組み立てられる", async () => {
    // D1 は作る途中の文字列も 2,000,000 バイトまでにする。改行は JSON で 2 バイト、制御文字は 6 バイトになるので、
    // 文字列の項目は保存した大きさの 6 倍で見積もり、作る前に決める
    const large = "\n".repeat(Math.ceil(MAX_FULL_REVISION_BYTES / 6) + 1);
    await db
      .update(findingTemplates)
      .set({ version: FULL_REVISION_INTERVAL, description: large })
      .where(eq(findingTemplates.id, 1));

    await updateTemplate({ title: "XSS v21" });

    const [row] = await revisionRows();
    expect(row).toMatchObject({
      version: FULL_REVISION_INTERVAL,
      full: false,
      data: { title: "XSS" },
      changedFields: ["title"],
    });
    expect(
      await loadRevisionSnapshot(
        asD1Database(db),
        "template",
        1,
        FULL_REVISION_INTERVAL,
        FULL_REVISION_INTERVAL + 1,
      ),
    ).toMatchObject({ title: "XSS", description: large });
  });

  it("条件に合わない行（バージョンの不一致など）は残さない", async () => {
    await runBatch(asD1Database(db), [
      recordRevision(asD1Database(db), {
        entity: "template",
        where: sql`${findingTemplates.id} = 1 AND ${findingTemplates.version} = 99`,
        next: { title: "別" },
        userId: MEMBER.id,
        now: NOW,
      }),
    ]);

    expect(await revisionRows()).toEqual([]);
  });

  it("Finding の発生箇所は並び順の配列で比べ、変更前の紐づけを残す", async () => {
    await db.insert(domains).values({ id: 1, name: "D" });
    await db.insert(endpoints).values([
      { id: 1, domainId: 1, method: "GET", path: "/a" },
      { id: 2, domainId: 1, method: "GET", path: "/b" },
    ]);
    await db.insert(findings).values({ id: 1, title: "F", domainId: 1 });
    await db.insert(findingLocations).values([
      { findingId: 1, endpointId: 2, parameter: "q", sortOrder: 1 },
      { findingId: 1, endpointId: 1, parameter: "", sortOrder: 0 },
    ]);
    const location = (endpointId: number, parameter: string) => ({
      endpointId,
      parameter,
      roleId: null,
      target: "OWN",
    });
    const record = (locations: unknown[]) =>
      runBatch(asD1Database(db), [
        recordRevision(asD1Database(db), {
          entity: "finding",
          where: eq(findings.id, 1),
          next: { locations, flowIds: [], testItemIds: [] },
          userId: MEMBER.id,
          now: NOW,
        }),
      ]);

    await record([location(1, ""), location(2, "q")]);
    expect((await revisionRows()).map((row) => row.changedFields)).toEqual([[]]);
    await db.delete(revisions);

    await record([location(2, "q"), location(1, "")]);
    const [row] = await revisionRows();
    expect(row?.data).toEqual({ locations: [location(1, ""), location(2, "q")] });
    expect(row?.changedFields).toEqual(["locations"]);
  });
});

/**
 * SQL の文の中で、関数の呼び出しに渡す引数の数の最大。名前の直後の括弧だけを関数の呼び出しとして数え、
 * 副問い合わせ（FROM (SELECT …)）の列の並びや、引用符の中は数えない
 */
function maxFunctionArgs(statement: string): number {
  // 括弧ごとに、関数の呼び出しなら引数の数、それ以外は null
  const counts: (number | null)[] = [];
  let max = 0;
  let quote: string | null = null;
  for (let i = 0; i < statement.length; i++) {
    const char = statement[i];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === "(") {
      const isCall = /\w/.test(statement[i - 1] ?? "");
      counts.push(isCall ? (/^\s*\)/.test(statement.slice(i + 1)) ? 0 : 1) : null);
    } else if (char === ",") {
      const top = counts.at(-1);
      if (top != null) counts[counts.length - 1] = top + 1;
    } else if (char === ")") {
      max = Math.max(max, counts.pop() ?? 0);
    }
  }
  return max;
}

describe("D1 の関数の引数の上限（32）", () => {
  it("全項目を残す文も、関数に渡す引数を 32 個以下にする", () => {
    const { sql: statement } = recordRevision(asD1Database(db), {
      entity: "finding",
      where: eq(findings.id, 1),
      next: {
        title: "A",
        notFound: true,
        severity: "高",
        feasibility: "高",
        severityReason: "",
        feasibilityReason: "",
        description: "",
        reproductionSteps: [""],
        solutions: "",
        otherRemarks: "",
        references: [],
        locations: [],
        testItemIds: [],
        flowIds: [],
        status: "WIP",
        assignedUserId: null,
        reviewerUserId: null,
        deleted: false,
      },
      userId: MEMBER.id,
      now: NOW,
    }).toSQL();

    expect(maxFunctionArgs(statement)).toBeLessThanOrEqual(32);
  });

  it("全項目の JSON は 16 組を超えても欠けずに作る", async () => {
    await db.insert(domains).values({ id: 1, name: "D" });
    await db
      .insert(findings)
      .values({ id: 1, title: "F", domainId: 1, version: FULL_REVISION_INTERVAL });
    await runBatch(asD1Database(db), [
      recordRevision(asD1Database(db), {
        entity: "finding",
        where: eq(findings.id, 1),
        next: { title: "G" },
        userId: MEMBER.id,
        now: NOW,
      }),
    ]);

    const [row] = await revisionRows();
    expect(Object.keys(row?.data ?? {})).toHaveLength(18);
    expect(row?.data).toMatchObject({ title: "F", assignedUserId: null, deleted: false });
  });
});

describe("recordRevision の読み取り行数", () => {
  it("対象の行は主キーで、紐づけは索引で読む", () => {
    const { sql: statement } = recordRevision(asD1Database(db), {
      entity: "finding",
      where: eq(findings.id, 1),
      next: { title: "A", locations: [], testItemIds: [], flowIds: [] },
      userId: MEMBER.id,
      now: NOW,
    }).toSQL();

    const plan = explainQueryPlan(sqlite, statement);
    expect(plan).toContain("SEARCH findings USING INTEGER PRIMARY KEY (rowid=?)");
    // 並べた副問い合わせ・json_each・作った表（c と s）の SCAN はメモリ上の走査で、表の行は読まない
    expect(plan.filter((step) => /^SCAN (?!\(subquery|json_each|c$|s$)/.test(step))).toEqual([]);
    // 紐づけは今の値として 1 回と、全項目を残すバージョンの分岐で 1 回だけ読む（式を使う場所ごとに読み直さない）
    for (const table of ["finding_locations", "finding_test_items", "finding_flows"]) {
      expect(plan.filter((step) => step.startsWith(`SEARCH ${table}`))).toHaveLength(2);
    }
    expect(
      plan.filter((step) => /^SEARCH finding_(locations|test_items|flows)/.test(step)),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining("finding_locations USING INDEX"),
        expect.stringContaining("finding_test_items USING"),
        expect.stringContaining("finding_flows USING"),
      ]),
    );
  });
});

describe("loadRevisionSnapshot", () => {
  /** バージョン 1 から順に title と description を変え、各バージョンの値を返す */
  async function makeVersions(count: number) {
    const states = [{ title: "XSS", description: "説明 1", notFound: false }];
    for (let version = 2; version <= count; version++) {
      // 3 バージョンごとに title だけ、それ以外は description だけを変える
      const previous = states.at(-1) as (typeof states)[number];
      const next =
        version % 3 === 0
          ? { ...previous, title: `XSS v${version}` }
          : { ...previous, description: `説明 ${version}` };
      await updateTemplate(next);
      states.push(next);
    }
    return states;
  }

  it("full の行の境界を跨いでも、すべてのバージョンを組み立てられる", async () => {
    const count = FULL_REVISION_INTERVAL * 2 + 5;
    const states = await makeVersions(count);

    for (let version = 1; version <= count; version++) {
      const snapshot = await loadRevisionSnapshot(asD1Database(db), "template", 1, version, count);
      expect(snapshot, `バージョン ${version}`).toMatchObject(states[version - 1] as object);
    }
  });

  it("記録を始める前のバージョンと、今より新しいバージョンは組み立てない", async () => {
    await db.update(findingTemplates).set({ version: 5 }).where(eq(findingTemplates.id, 1));
    await updateTemplate({ title: "XSS v6" });

    expect(await loadRevisionSnapshot(asD1Database(db), "template", 1, 4, 6)).toBeUndefined();
    expect(await loadRevisionSnapshot(asD1Database(db), "template", 1, 7, 6)).toBeUndefined();
    expect(await loadRevisionSnapshot(asD1Database(db), "template", 1, 5, 6)).toMatchObject({
      title: "XSS",
    });
  });

  it("行の無い対象は今のバージョンだけを組み立てる", async () => {
    expect(await loadRevisionSnapshot(asD1Database(db), "template", 1, 1, 1)).toMatchObject({
      title: "XSS",
      references: [],
    });
  });

  it("閲覧の権限を確かめた後に行が無くなった対象は、無いバージョンとして扱う", async () => {
    await updateTemplate({ title: "XSS v2" });
    await db.delete(revisions);
    await db.delete(findingTemplates).where(eq(findingTemplates.id, 1));

    expect(await loadRevisionSnapshot(asD1Database(db), "template", 1, 2, 2)).toBeUndefined();
  });
});

describe("loadRevisionItems", () => {
  it("新しい順に変更後のバージョンを返し、変わった項目の無い行は除く", async () => {
    await updateTemplate({ title: "A" });
    await db
      .update(findingTemplates)
      .set({ version: FULL_REVISION_INTERVAL })
      .where(eq(findingTemplates.id, 1));
    await updateTemplate({ title: "A" });

    expect(await loadRevisionItems(asD1Database(db), "template", 1)).toEqual({
      items: [
        {
          version: 2,
          changedFields: ["title"],
          user: { id: MEMBER.id, username: MEMBER.username },
          createdAt: NOW,
        },
      ],
      oldestVersion: 1,
    });
  });
});
