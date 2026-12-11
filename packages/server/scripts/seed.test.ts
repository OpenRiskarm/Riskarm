import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  AUTHZ_FINDING_TEMPLATE_TITLE,
  isHttpUrl,
  normalizeEndpointPath,
  referenceSchema,
} from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { verifyPassword } from "../src/lib/crypto";
import { createTestDb, type TestSqlite } from "../src/test/test-db";
import { buildSqlStatements, generateSeedData } from "./seed";
import { sampleLibrary } from "./seed-sample";
import { buildSeedTemplates, type SeedTemplate } from "./seed-types";

/**
 * seed.sql はコミット済みの生成物。ハッシュ方式を変えて再生成し忘れると e2e のログインだけが壊れるので、
 * ここで形式のずれを検出する（再生成: pnpm seed:sql）。
 */
const SEEDED_CREDENTIALS = [
  { username: "admin", password: "Password123!" },
  { username: "engineer", password: "Password123!" },
  { username: "reviewer", password: "Password123!" },
];

describe("seed.sql", () => {
  const sql = readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8");

  function findPasswordHash(username: string): string | undefined {
    const pattern = new RegExp(
      `INSERT INTO users \\([^)]*\\) VALUES \\(\\d+, '${username}', '([^']*)'`,
    );
    return sql.match(pattern)?.[1];
  }

  it.each(SEEDED_CREDENTIALS)(
    "$username のハッシュが現行の verifyPassword で検証できる",
    async ({ username, password }) => {
      const hash = findPasswordHash(username);
      expect(hash, `seed.sql に ${username} の行が見つかりません`).toBeDefined();
      expect(await verifyPassword(password, hash as string)).toBe(true);
    },
  );

  it("誤ったパスワードは拒否される", async () => {
    const hash = findPasswordHash("admin") as string;
    expect(await verifyPassword("WrongPassword!", hash)).toBe(false);
  });
});

describe("サンプルデータの内容", () => {
  // 再現手順は番号付きリストで表示されるので、本文に番号を書くと「1. 1. …」と二重になる
  it("再現手順の本文に手書きの番号を含めない", async () => {
    const data = await generateSeedData({ password: "a-strong-password-123" });
    const steps = [...data.templates, ...data.findings].flatMap(
      (row) => JSON.parse(row.reproductionSteps) as string[],
    );

    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step).not.toMatch(/^\s*\d+[.)．]/);
    }
  });

  it("コミット済みの seed.sql も番号なしの再現手順になっている", () => {
    const sql = readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8");
    expect(sql).not.toMatch(/\["\d+\. /);
  });

  it("コミット済みの seed.sql は現行のマイグレーションに外部キー込みで適用できる", async () => {
    const { sqlite } = createTestDb();
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8"));
    const count = (table: string) =>
      (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

    // seed-sample.ts を変えて pnpm seed:sql を忘れると件数が合わなくなる
    expect(count("perspectives")).toBe(sampleLibrary().perspectives.length);
    expect(count("endpoints")).toBeGreaterThan(0);
    expect(count("finding_locations")).toBeGreaterThan(0);
    expect(count("finding_test_items")).toBeGreaterThan(0);
    expect(count("flow_steps")).toBeGreaterThan(0);
    // role_id は NULL を許すので、ロール名の誤りはサブクエリが NULL を返して黙って入る
    const seeded = await generateSeedData({ password: "a-strong-password-123" });
    const namedRoles = seeded.flows.flatMap((f) => f.steps).filter((s) => s.roleName !== null);
    expect(count("flow_steps WHERE role_id IS NOT NULL")).toBe(namedRoles.length);
    const linked = sqlite
      .prepare("SELECT count(*) AS n FROM perspectives WHERE default_template_id IS NOT NULL")
      .get() as { n: number };
    expect(linked.n).toBeGreaterThan(0);
  });

  it("コミット済みの seed.sql の参考文献は構造化した形で保存されている", () => {
    const { sqlite } = createTestDb();
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8"));
    const rows = sqlite
      .prepare(
        'SELECT "references" AS refs FROM findings UNION ALL SELECT "references" FROM finding_templates',
      )
      .all() as { refs: string }[];

    expect(rows.length).toBeGreaterThan(0);
    for (const { refs } of rows) {
      expect(z.array(referenceSchema).safeParse(JSON.parse(refs)).success, refs).toBe(true);
    }
  });

  it("サンプルの診断項目は進捗と結果がばらつき、要確認・脆弱性ありを含む。認可マトリクスにロールとセルがある", () => {
    const { sqlite } = createTestDb();
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8"));
    const values = (sql: string) =>
      (sqlite.prepare(sql).all() as { v: string }[]).map((row) => row.v);

    expect(values("SELECT DISTINCT result AS v FROM test_items")).toEqual(
      expect.arrayContaining(["SUSPICIOUS", "VULNERABLE", "PASSED", "UNDETERMINED"]),
    );
    expect(values("SELECT DISTINCT progress AS v FROM test_items").length).toBeGreaterThanOrEqual(
      4,
    );
    expect(values("SELECT name AS v FROM domain_roles").length).toBeGreaterThanOrEqual(2);
    // 期待と結果の不一致を1件以上含める（不一致の強調表示を確かめられるように）
    expect(
      values(
        "SELECT endpoint_id AS v FROM authz_cells WHERE expected IS NOT NULL AND actual != 'UNVERIFIED' AND expected != actual",
      ).length,
    ).toBeGreaterThan(0);
  });

  // 認可マトリクスの食い違いから Finding を作成するときに、タイトルでこのテンプレートを探す
  it("認可不備のテンプレートがあり、認可の診断観点の既定テンプレートになっている", () => {
    const { sqlite } = createTestDb();
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8"));
    const template = sqlite
      .prepare("SELECT id, not_found AS notFound FROM finding_templates WHERE title = ?")
      .get(AUTHZ_FINDING_TEMPLATE_TITLE) as { id: number; notFound: number } | undefined;
    expect(template?.notFound).toBe(0);
    const linked = sqlite
      .prepare("SELECT title FROM perspectives WHERE default_template_id = ? ORDER BY sort_order")
      .all(template?.id) as { title: string }[];
    expect(linked.map((row) => row.title)).toEqual(["認可制御の不備（IDOR / BOLA）", "権限昇格"]);
  });

  it("診断項目は診断観点の対象に合わせ、エンドポイントには対象メソッドに合うものだけを作る", async () => {
    const data = await generateSeedData({ password: "a-strong-password-123" });
    expect(data.testItems.some((item) => "flowId" in item)).toBe(true);
    for (const item of data.testItems) {
      const perspective = data.perspectives.find((p) => p.id === item.perspectiveId);
      if ("flowId" in item) {
        expect(perspective?.target, `${item.flowId} × ${item.perspectiveId}`).toBe("FLOW");
        continue;
      }
      const endpoint = data.endpoints.find((e) => e.id === item.endpointId);
      const methods = perspective?.appliesToMethods ?? [];
      expect(perspective?.target ?? "ENDPOINT", `${item.endpointId} × ${item.perspectiveId}`).toBe(
        "ENDPOINT",
      );
      expect(
        methods.length === 0 || methods.includes(endpoint?.method ?? ""),
        `${item.endpointId} × ${item.perspectiveId}`,
      ).toBe(true);
    }
  });

  // API は遷移フローの診断観点の対象メソッドを空にして保存する。seed も同じ形にする
  it("遷移フローの診断観点は対象メソッドを持たない", () => {
    const flowPerspectives = sampleLibrary().perspectives.filter((p) => p.target === "FLOW");
    expect(flowPerspectives.length).toBeGreaterThan(0);
    expect(flowPerspectives.filter((p) => p.appliesToMethods.length > 0)).toEqual([]);
  });

  // REPLACE は行を削除してから入れ直すため、ON DELETE が発火して後から登録した行が消えたり、
  // test_items.perspective_id（RESTRICT）に当たって再実行が失敗したりする
  it("コミット済みの seed.sql は再実行でき、後から登録した行を消さない", () => {
    const { sqlite } = createTestDb();
    const seedSql = readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8");
    sqlite.exec(seedSql);
    const stepCount = (
      sqlite.prepare("SELECT count(*) AS n FROM flow_steps").get() as { n: number }
    ).n;
    sqlite.exec(`
      INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at)
        VALUES (100, 1, 'GET', '/added', '[]', 'now', 'now');
      INSERT INTO test_items (id, domain_id, endpoint_id, perspective_id, created_at, updated_at)
        VALUES (100, 1, 100, 1, 'now', 'now');
      UPDATE test_items SET note = '編集' WHERE endpoint_id = 1 AND perspective_id = 4;
      INSERT INTO revisions (entity_type, entity_id, version, full, data, changed_fields, created_at)
        VALUES ('finding', 1, 1, 0, '{}', '["title"]', 'now'), ('finding', 9999, 1, 0, '{}', '["title"]', 'now');
    `);

    sqlite.exec(seedSql);
    // seed の値に戻した Finding の更新履歴は消す（バージョンを戻すので、残すと次の保存がバージョンの番号の重なりで失敗する）
    expect(
      sqlite.prepare("SELECT entity_id AS id FROM revisions ORDER BY entity_id").all(),
    ).toEqual([{ id: 9999 }]);

    const one = (sql: string) => sqlite.prepare(sql).get() as Record<string, unknown>;
    expect(one("SELECT count(*) AS n FROM test_items WHERE id = 100").n).toBe(1);
    // ステップは遷移フローごとに置き換えるので、流し直しても増えない
    expect(one("SELECT count(*) AS n FROM flow_steps").n).toBe(stepCount);
    expect(one("SELECT count(*) AS n FROM endpoints WHERE id = 100").n).toBe(1);
    // サンプルの行はサンプルの値に戻す
    expect(
      one("SELECT note FROM test_items WHERE endpoint_id = 1 AND perspective_id = 4").note,
    ).not.toBe("編集");
  });

  it("サンプルのエンドポイントを削除して同じキーで作り直した DB にも流せ、削除状態を保つ", () => {
    const { sqlite } = createTestDb();
    const seedSql = readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8");
    sqlite.exec(seedSql);
    sqlite.exec(`
      UPDATE endpoints SET deleted = 1, deleted_at = 'now' WHERE id = 1;
      INSERT INTO endpoints (id, domain_id, method, path, parameters, created_at, updated_at)
        SELECT 100, domain_id, method, path, '[]', 'now', 'now' FROM endpoints WHERE id = 1;
    `);

    expect(() => sqlite.exec(seedSql)).not.toThrow();
    const row = sqlite.prepare("SELECT deleted FROM endpoints WHERE id = 1").get() as {
      deleted: number;
    };
    expect(row.deleted).toBe(1);
  });

  // 診断項目とロールは主キー以外にも一意制約があるため、id が一致しない既存の行とも衝突しうる
  it("診断項目やロールを手で作った DB に流しても、組み合わせ・名前の一意制約で失敗しない", () => {
    const { sqlite } = createTestDb();
    const seedSql = readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8");
    const withoutSamples = seedSql
      .split("\n")
      .filter(
        (line) => !/INTO (test_items|finding_test_items|domain_roles|authz_cells) /.test(line),
      )
      .join("\n");
    sqlite.exec(withoutSamples);
    sqlite.exec(`
      INSERT INTO test_items (id, domain_id, endpoint_id, perspective_id, created_at, updated_at)
        VALUES (1, 1, 1, 1, 'now', 'now'), (2, 1, 1, 4, 'now', 'now');
      INSERT INTO domain_roles (id, domain_id, name, created_at, updated_at)
        VALUES (1, 1, '管理者', 'now', 'now');
    `);

    expect(() => sqlite.exec(seedSql)).not.toThrow();
    const count = (sql: string) => (sqlite.prepare(sql).get() as { n: number }).n;
    expect(count("SELECT count(*) AS n FROM test_items WHERE id = 1 AND perspective_id = 1")).toBe(
      1,
    );
    expect(count("SELECT count(*) AS n FROM domain_roles WHERE name = '管理者'")).toBe(1);
    expect(count("SELECT count(*) AS n FROM authz_cells")).toBeGreaterThan(0);
  });

  it("診断観点・テンプレート・Finding の参考文献はすべて http(s) の URL で、発行元を持つ", async () => {
    const data = await generateSeedData({ password: "a-strong-password-123" });
    const references = [
      ...data.perspectives.flatMap((p) => p.references),
      ...[...data.templates, ...data.findings].flatMap((row) =>
        z.array(referenceSchema).parse(JSON.parse(row.references)),
      ),
    ];
    expect(references.length).toBeGreaterThanOrEqual(data.perspectives.length);
    for (const ref of references) {
      expect(isHttpUrl(ref.url), ref.url).toBe(true);
      expect(ref.publisher, ref.url).toBeDefined();
    }
  });

  it("エンドポイントのパスは正規化済み", async () => {
    const data = await generateSeedData({ password: "a-strong-password-123" });
    for (const endpoint of data.endpoints) {
      expect(normalizeEndpointPath(endpoint.path)).toBe(endpoint.path);
    }
  });
});

/** テンプレートの組み立てを確かめるための、本文が空のテンプレート */
const TEMPLATE: SeedTemplate = {
  id: 1,
  title: "テンプレート",
  description: "",
  severity: "高",
  feasibility: "高",
  severityReason: "",
  feasibilityReason: "",
  reproductionSteps: [],
  otherRemarks: "",
  references: [],
};

describe("診断観点マスタ", () => {
  it("テンプレートの対策方法は紐付く診断観点から作り、食い違えば生成を止める", () => {
    const templates = { a: TEMPLATE };
    expect(
      buildSeedTemplates(templates, [
        { title: "x", remediation: "検証する", category: "", template: "a" },
      ])[0].solutions,
    ).toMatch(/^!!TODO!! .*\n\n検証する$/);
    expect(() =>
      buildSeedTemplates(templates, [
        { title: "x", remediation: "検証する", category: "", template: "a" },
        { title: "y", remediation: "別の対策", category: "", template: "a" },
      ]),
    ).toThrow(/x、y/);
    expect(() => buildSeedTemplates(templates, [])).toThrow(/a/);
  });

  it("診断観点の専用テンプレートも集め、id や題名が重なれば生成を止める", () => {
    const own = { ...TEMPLATE, id: 100, title: "専用" };
    const built = buildSeedTemplates({}, [
      { title: "x", remediation: "検証する", category: "", template: own },
    ]);
    expect(built.map((t) => [t.id, t.title])).toEqual([[100, "専用"]]);
    expect(built[0].solutions).toMatch(/検証する$/);
    expect(() =>
      buildSeedTemplates({}, [
        { title: "x", remediation: "a", category: "", template: own },
        { title: "y", remediation: "b", category: "", template: { ...own, title: "別" } },
      ]),
    ).toThrow(/100/);
    expect(() =>
      buildSeedTemplates({}, [
        { title: "x", remediation: "a", category: "", template: own },
        { title: "y", remediation: "b", category: "", template: { ...own, id: 101 } },
      ]),
    ).toThrow(/専用/);
  });
});

describe("属性", () => {
  type SeedData = Awaited<ReturnType<typeof generateSeedData>>;

  /** 診断観点とテンプレートの属性の名前と分類が、seed の値と一致することを確かめる */
  function expectSeedAttributes(
    sqlite: TestSqlite,
    data: Pick<SeedData, "perspectives" | "templates">,
  ) {
    const rows = sqlite.prepare("SELECT id, name FROM attributes").all() as {
      id: number;
      name: string;
    }[];
    const nameById = new Map(rows.map((row) => [row.id, row.name]));
    const select = (sql: string, title: string) =>
      sqlite.prepare(sql).get(title) as { attribute_ids: string; category?: string };
    const namesOf = (json: string) =>
      (JSON.parse(json) as number[]).map((id) => nameById.get(id)).sort();
    for (const p of data.perspectives) {
      const row = select("SELECT attribute_ids FROM perspectives WHERE title = ?", p.title);
      expect(namesOf(row.attribute_ids), p.title).toEqual([...p.attributes].sort());
    }
    for (const t of data.templates) {
      const row = select(
        "SELECT attribute_ids, category FROM finding_templates WHERE title = ?",
        t.title,
      );
      expect({ attributes: namesOf(row.attribute_ids), category: row.category }, t.title).toEqual({
        attributes: [...t.attributes].sort(),
        category: t.category,
      });
    }
  }

  it("テンプレートの属性は紐付く診断観点の和にし、分類が食い違えば生成を止める", () => {
    const templates = { a: TEMPLATE };
    const linked = (title: string, category: string, attributes: string[]) => ({
      title,
      remediation: "検証する",
      category,
      attributes,
      template: "a" as const,
    });
    expect(
      buildSeedTemplates(templates, [
        linked("x", "設定", ["AWS"]),
        linked("y", "設定", ["LLM", "AWS"]),
      ])[0],
    ).toMatchObject({ category: "設定", attributes: ["AWS", "LLM"] });
    expect(() =>
      buildSeedTemplates(templates, [linked("x", "設定", []), linked("y", "認証", [])]),
    ).toThrow(/x、y/);
  });

  it("コミット済みの seed.sql は属性を名前から解決する", async () => {
    const { sqlite } = createTestDb();
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8"));
    expectSeedAttributes(sqlite, await generateSeedData({ password: "a-strong-password-123" }));
  });
});

describe("本番の初期化（--admin-only）", () => {
  it("管理者と設定だけを、既存の行を上書きしない形で入れ、診断観点とテンプレートを入れない", async () => {
    const sql = buildSqlStatements(
      await generateSeedData({ password: "a-strong-password-123", adminOnly: true }),
      { keepExisting: true },
    );
    // 運用中に再実行しても、管理者のパスワードや報告書の設定を戻さない
    const statements = sql.split("\n");
    expect(statements.map((s) => s.match(/^INSERT INTO (\w+) /)?.[1])).toEqual([
      "users",
      "settings",
    ]);
    for (const statement of statements) {
      expect(statement).toMatch(/ ON CONFLICT DO NOTHING;$/);
    }
  });

  it("既存の行がある DB に流しても上書きしない", async () => {
    const { sqlite } = createTestDb();
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../seed.sql"), "utf8"));
    sqlite.exec("UPDATE settings SET report_title = '運用中の題名' WHERE id = 1");

    sqlite.exec(
      buildSqlStatements(
        await generateSeedData({ password: "a-strong-password-123", adminOnly: true }),
        { keepExisting: true },
      ),
    );
    const row = sqlite.prepare("SELECT report_title FROM settings WHERE id = 1").get() as {
      report_title: string;
    };
    expect(row.report_title).toBe("運用中の題名");
  });
});
