import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SYNC_ROW_KINDS, SYNC_SNAPSHOT_KINDS, SYNC_SNAPSHOTS_MAX_LIMIT } from "@riskarm/shared";
import { sign } from "hono/jwt";
import { getPlatformProxy } from "wrangler";
import app from "../src/index";

/**
 * 主要な API を miniflare のローカル D1 に対して実行し、D1 が返す rows_read / rows_written を集計する。
 * D1 の課金は読み取った行数（索引の走査を含む）で決まるため、D1 自身が返す値を使う。
 *
 * 規模は想定の上限に合わせる: 2 ドメイン × 300 エンドポイント × 30 診断観点、ロール 5 件、スキャン記録 50 件。
 * 測る対象のドメインと同じ規模のドメインをもう1つ置き、他のドメインの行まで読んでいないかを確かめる。
 */

const ENDPOINTS_PER_DOMAIN = 300;
const PERSPECTIVES = 30;
const ROLES_PER_DOMAIN = 5;
const SCAN_RUNS_PER_DOMAIN = 50;
/** スキャン記録 1 件あたりの対象エンドポイントとファイルの件数 */
const SCAN_RUN_ENDPOINTS = 10;
const SCAN_RUN_FILES = 2;
/** 報告書の計測に使う遷移フローと Finding。Finding は遷移フローを 2 件ずつ紐づける */
const FLOWS = 10;
const FLOW_STEPS = 10;
const FLOW_PERSPECTIVES = 5;
const FINDINGS = 20;
const BULK_FINDINGS = 100;
const BULK_FIRST_FINDING_ID = 1001;
/** 更新履歴の計測で重ねるバージョンの数。全項目の行（20 バージョンごと）を跨ぐ */
const REVISIONS = 25;
const DOMAIN_1_FIRST_ITEM_ID = ENDPOINTS_PER_DOMAIN * PERSPECTIVES + 1;
const JWT_SECRET = "measure-d1-usage-secret-0123456789";

const MIGRATIONS_DIR = join(import.meta.dirname, "../src/db/migrations");
const STATEMENT_SEPARATOR = "--> statement-breakpoint";

export type Usage = { queries: number; rowsRead: number; rowsWritten: number };
export type Measurement = Usage & { operation: string; status: number };

type D1Meta = { rows_read?: number; rows_written?: number };

const isReadOnly = (query: string) => /^\s*(select|with)\b/i.test(query);

/**
 * D1 の結果の meta を数える D1Database。
 * drizzle は SELECT と RETURNING を `raw()` で実行し、`raw()` は meta を返さないため、
 * 読み取りの文は `all()` をもう一度実行して meta を得る（書き込みの文は二重に実行しない）。
 */
export function countingD1(db: D1Database, usage: Usage): D1Database {
  const record = (meta: D1Meta | undefined) => {
    usage.queries += 1;
    usage.rowsRead += meta?.rows_read ?? 0;
    usage.rowsWritten += meta?.rows_written ?? 0;
  };
  const wrap = (query: string, stmt: D1PreparedStatement): D1PreparedStatement =>
    ({
      bind: (...values: unknown[]) => wrap(query, stmt.bind(...values)),
      async all() {
        const result = await stmt.all();
        record(result.meta);
        return result;
      },
      async run() {
        const result = await stmt.run();
        record(result.meta);
        return result;
      },
      async first(column?: string) {
        const { results, meta } = await stmt.all<Record<string, unknown>>();
        record(meta);
        const row = results[0] ?? null;
        return column === undefined || row === null ? row : row[column];
      },
      async raw(options?: { columnNames?: boolean }) {
        if (isReadOnly(query)) {
          const rows = await stmt.raw(options as { columnNames: true });
          record((await stmt.all()).meta);
          return rows;
        }
        // 書き込み（RETURNING）は二重に実行できないので all() で1回だけ実行して配列に直す。
        // 結合が無いので列名は重ならない
        const { results, meta } = await stmt.all<Record<string, unknown>>();
        record(meta);
        const rows = results.map((row) => Object.values(row));
        return options?.columnNames ? [Object.keys(results[0] ?? {}), ...rows] : rows;
      },
      unwrap: () => stmt,
    }) as unknown as D1PreparedStatement;

  return {
    prepare: (query: string) => wrap(query, db.prepare(query)),
    async batch(statements: D1PreparedStatement[]) {
      const unwrapped = statements.map((stmt) =>
        (stmt as unknown as { unwrap: () => D1PreparedStatement }).unwrap(),
      );
      const results = await db.batch(unwrapped);
      for (const result of results) record(result.meta);
      return results;
    },
    exec: (query: string) => db.exec(query),
    dump: () => db.dump(),
    withSession: () => {
      throw new Error("withSession は計測の対象外です");
    },
  } as unknown as D1Database;
}

/** include で一部だけ適用すると、その間に行を入れて、行のある DB へのマイグレーションを検証できる */
export async function applyMigrations(
  db: D1Database,
  include: (file: string) => boolean = () => true,
) {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql") && include(f))
    .sort();
  for (const file of files) {
    const statements = readFileSync(join(MIGRATIONS_DIR, file), "utf8")
      .split(STATEMENT_SEPARATOR)
      .map((s) => s.trim())
      .filter(Boolean);
    await db.batch(statements.map((s) => db.prepare(s)));
  }
}

const range = (n: number, start = 1) => Array.from({ length: n }, (_, i) => i + start);

/** ドメイン 1 と 2 に同じ規模のデータを入れる。ドメイン 1 の診断項目は計測の展開で作る */
export async function seed(db: D1Database) {
  const now = new Date().toISOString();
  const methods = ["GET", "POST", "PUT", "DELETE"];
  const statements = [
    db.prepare(
      "INSERT INTO users (id, username, password_hash, is_admin) VALUES (1, 'admin', 'x', 1), (2, 'engineer', 'x', 0)",
    ),
    ...[1, 2].map((domainId) =>
      db
        .prepare(
          "INSERT INTO domains (id, name, url, start_date, end_date, survey_items, created_at) VALUES (?, ?, ?, '2026-10-01', '2026-10-31', '[]', ?)",
        )
        .bind(domainId, `Domain ${domainId}`, `https://d${domainId}.example.com`, now),
    ),
    db
      .prepare(
        `INSERT INTO perspectives (title, "references", applies_to_methods, sort_order, created_at, updated_at)
         SELECT '診断観点 ' || value, '[]', '[]', value, ?, ? FROM json_each(?)`,
      )
      .bind(now, now, JSON.stringify(range(PERSPECTIVES))),
    db
      .prepare(
        `INSERT INTO endpoints (domain_id, method, path, parameters, created_at, updated_at)
         SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), '[]', ?, ?
         FROM json_each(?)`,
      )
      .bind(
        now,
        now,
        JSON.stringify(
          [1, 2].flatMap((domainId) =>
            range(ENDPOINTS_PER_DOMAIN).map((i) => [
              domainId,
              methods[i % methods.length],
              `/api/resource${i}/{id}`,
            ]),
          ),
        ),
      ),
    db
      .prepare(
        `INSERT INTO domain_roles (domain_id, name, sort_order, created_at, updated_at)
         SELECT json_extract(value, '$[0]'), 'ロール' || json_extract(value, '$[1]'), json_extract(value, '$[1]'), ?, ?
         FROM json_each(?)`,
      )
      .bind(
        now,
        now,
        JSON.stringify([1, 2].flatMap((d) => range(ROLES_PER_DOMAIN).map((i) => [d, i]))),
      ),
    // すべてのロール × エンドポイントのセル
    db
      .prepare(
        `INSERT INTO authz_cells (endpoint_id, role_id, expected, actual, updated_at)
         SELECT e.id, r.id, 'ALLOW', 'DENY', ? FROM endpoints e JOIN domain_roles r ON r.domain_id = e.domain_id`,
      )
      .bind(now),
    // 半分のエンドポイントを他の利用者のデータの行に分け、そのセルも入れる
    db.prepare(
      "INSERT INTO authz_split_endpoints (endpoint_id) SELECT id FROM endpoints WHERE id % 2 = 0",
    ),
    db
      .prepare(
        `INSERT INTO authz_cells (endpoint_id, role_id, target, expected, actual, updated_at)
         SELECT e.id, r.id, 'OTHER', 'DENY', 'ALLOW', ? FROM endpoints e JOIN domain_roles r ON r.domain_id = e.domain_id WHERE e.id % 2 = 0`,
      )
      .bind(now),
    // ドメイン 2 の診断項目（ドメイン 1 は計測の展開で作る）
    db
      .prepare(
        `INSERT INTO test_items (domain_id, endpoint_id, perspective_id, created_at, updated_at)
         SELECT e.domain_id, e.id, p.id, ?, ? FROM endpoints e CROSS JOIN perspectives p WHERE e.domain_id = 2`,
      )
      .bind(now, now),
    // スキャン記録。i 件目はドメインの i 番目から 10 件のエンドポイントを対象にする
    db
      .prepare(
        `INSERT INTO scan_runs (domain_id, tool, executed_at, created_at, updated_at)
         SELECT json_extract(value, '$[0]'), 'tool' || json_extract(value, '$[1]'), ?, ?, ? FROM json_each(?)`,
      )
      .bind(
        now,
        now,
        now,
        JSON.stringify([1, 2].flatMap((d) => range(SCAN_RUNS_PER_DOMAIN).map((i) => [d, i]))),
      ),
    db.prepare(
      `INSERT INTO scan_run_endpoints (scan_run_id, endpoint_id)
       SELECT s.id, e.id FROM scan_runs s JOIN endpoints e ON e.domain_id = s.domain_id
       WHERE e.id - (s.domain_id - 1) * ${ENDPOINTS_PER_DOMAIN} - (s.id - (s.domain_id - 1) * ${SCAN_RUNS_PER_DOMAIN}) BETWEEN 0 AND ${SCAN_RUN_ENDPOINTS - 1}`,
    ),
    db
      .prepare(
        `INSERT INTO scan_run_files (scan_run_id, storage_key, filename, size, content_type, created_at)
         SELECT s.id, 'scan-runs/' || s.id || '-' || f.value, 'result' || f.value || '.json', 1024, 'application/json', ?
         FROM scan_runs s CROSS JOIN json_each(?) f`,
      )
      .bind(now, JSON.stringify(range(SCAN_RUN_FILES))),
  ];
  await db.batch(statements);
}

export async function runD1UsageAudit(): Promise<Measurement[]> {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: false });
  try {
    await applyMigrations(proxy.env.DB);
    await seed(proxy.env.DB);

    const usage: Usage = { queries: 0, rowsRead: 0, rowsWritten: 0 };
    const env = {
      DB: countingD1(proxy.env.DB, usage),
      JWT_SECRET,
      ATTACHMENT_SIGNING_KEY: "measure-d1-usage-signing-key-0123456789",
    };
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = await sign(
      { id: 2, username: "engineer", isAdmin: false, exp },
      JWT_SECRET,
      "HS256",
    );
    const adminToken = await sign(
      { id: 1, username: "admin", isAdmin: true, exp },
      JWT_SECRET,
      "HS256",
    );

    const measurements: Measurement[] = [];
    const request = async (
      operation: string,
      path: string,
      body?: unknown,
      method = "POST",
      bearer = token,
    ) => {
      const res = await app.request(
        path,
        {
          method: body === undefined ? "GET" : method,
          body: body === undefined ? undefined : JSON.stringify(body),
          headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
        },
        env,
      );
      if (!res.ok) {
        throw new Error(`${operation}: ${res.status} ${await res.text()}`);
      }
      return res;
    };
    const measure = async (
      operation: string,
      path: string,
      body?: unknown,
      method = "POST",
      bearer = token,
    ) => {
      Object.assign(usage, { queries: 0, rowsRead: 0, rowsWritten: 0 });
      const res = await request(operation, path, body, method, bearer);
      measurements.push({ operation, status: res.status, ...usage });
    };

    // 展開の上限は 2000 組。60 エンドポイント × 30 診断観点 = 1800 組ずつ 5 回で 9000 件を作る
    const perspectiveIds = range(PERSPECTIVES);
    for (let chunk = 0; chunk < ENDPOINTS_PER_DOMAIN / 60; chunk++) {
      await measure(
        `診断項目の展開 ${chunk + 1} 回目（1800 件を作成）`,
        "/api/domains/1/test-items/expand",
        { endpointIds: range(60, chunk * 60 + 1), perspectiveIds },
      );
    }
    await measure("診断項目の展開（1800 件がすべて作成済み）", "/api/domains/1/test-items/expand", {
      endpointIds: range(60),
      perspectiveIds,
    });

    await measure("診断項目のマトリクス（300 × 30）", "/api/domains/1/test-items/matrix");
    await measure("診断項目一覧（1 ページ目、50 件）", "/api/domains/1/test-items");
    await measure(
      "診断項目一覧（結果で降順ソート、2 ページ目）",
      "/api/domains/1/test-items?sort=result&order=desc&page=2",
    );
    await measure("診断項目一覧（診断観点を指定）", "/api/domains/1/test-items?perspectiveId=3");
    await measure("診断項目一覧（エンドポイントを指定）", "/api/domains/1/test-items?endpointId=5");
    await measure(
      "診断項目の一括変更（1800 件）",
      "/api/domains/1/test-items/bulk",
      // seed でドメイン 2 の項目が先に id を使うので、ドメイン 1 の項目はその後ろ
      { testItemIds: range(1800, DOMAIN_1_FIRST_ITEM_ID), assigneeUserId: 2 },
      "PUT",
    );
    await measure("担当診断項目の一覧（1800 件）", "/api/users/2/test-items");
    await measure("診断項目の詳細（パネル）", `/api/test-items/${DOMAIN_1_FIRST_ITEM_ID}`);
    await measure("認可マトリクス（300 × 5、半分を分割）", "/api/domains/1/authz");
    await measure(
      `スキャン記録の作成（対象 ${SCAN_RUN_ENDPOINTS} 件）`,
      "/api/domains/1/scan-runs",
      {
        tool: "nuclei",
        executedAt: new Date().toISOString(),
        endpointIds: range(SCAN_RUN_ENDPOINTS, 100),
      },
    );
    await measure(`スキャン記録一覧（${SCAN_RUNS_PER_DOMAIN + 1} 件）`, "/api/domains/1/scan-runs");
    await measure(
      "スキャン記録一覧（エンドポイントを指定）",
      "/api/domains/1/scan-runs?endpointId=5",
    );
    await measure("スキャンのツール名の候補", "/api/scan-runs/tools");

    await measure("報告書（遷移フローなし）", "/api/reports/domains/1");
    // 遷移フロー、その診断観点の診断項目、遷移フローを紐づけた Finding を作る（計測しない）
    const now = new Date().toISOString();
    await proxy.env.DB.prepare(
      `INSERT INTO perspectives (title, "references", applies_to_methods, sort_order, target, created_at, updated_at)
       SELECT '遷移フローの診断観点 ' || value, '[]', '[]', value, 'FLOW', ?, ? FROM json_each(?)`,
    )
      .bind(now, now, JSON.stringify(range(FLOW_PERSPECTIVES)))
      .run();
    const flowIds: number[] = [];
    for (const i of range(FLOWS)) {
      const res = await request("遷移フローの作成", "/api/domains/1/flows", {
        name: `遷移フロー ${i}`,
        steps: range(FLOW_STEPS).map((step) => ({
          content: `ステップ ${step}`,
          endpointId: step,
          roleId: 1,
        })),
      });
      flowIds.push(((await res.json()) as { id: number }).id);
    }
    await request("遷移フローの診断項目の展開", "/api/domains/1/test-items/expand", {
      flowIds,
      perspectiveIds: range(FLOW_PERSPECTIVES, PERSPECTIVES + 1),
    });
    const createdFindingIds: number[] = [];
    for (const i of range(FINDINGS)) {
      const res = await request("Finding の作成", "/api/domains/1/findings", {
        title: `Finding ${i}`,
        flowIds: [flowIds[i % FLOWS], flowIds[(i + 1) % FLOWS]],
      });
      createdFindingIds.push(((await res.json()) as { id: number }).id);
    }
    await measure(
      `報告書（遷移フロー ${FLOWS} 件 × ${FLOW_STEPS} ステップ、Finding ${FINDINGS} 件）`,
      "/api/reports/domains/1",
    );

    // 更新履歴: 本文と紐づけを保存し、バージョンを重ねてから一覧と古いバージョンを読む
    const historyFindingId = createdFindingIds[0] as number;
    const saveFinding = (operation: string, version: number) =>
      [
        operation,
        `/api/findings/${historyFindingId}`,
        { title: `更新履歴 ${version}`, description: "説明".repeat(500), flowIds, version },
        "PUT",
      ] as const;
    await measure(
      ...saveFinding(`Finding の保存（遷移フロー ${FLOWS} 件の紐づけ、バージョンを残す）`, 1),
    );
    for (let version = 2; version < REVISIONS; version++) {
      await request(...saveFinding("Finding の保存", version));
    }
    await measure(
      `Finding の更新履歴の一覧（${REVISIONS} バージョン）`,
      `/api/findings/${historyFindingId}/revisions`,
    );
    await measure(
      "Finding の古いバージョン（全項目の行から 19 バージョンを当てる）",
      `/api/findings/${historyFindingId}/revisions/1`,
    );

    // 一覧の 1 ページの最大件数の Finding をまとめて操作する。engineer が担当者（計測しない）
    await proxy.env.DB.prepare(
      `INSERT INTO findings (id, title, domain_id, assigned_user_id, reproduction_steps, "references", created_at, updated_at)
       SELECT value, '一括操作 ' || value, 1, 2, '[""]', '[]', ?, ? FROM json_each(?)`,
    )
      .bind(now, now, JSON.stringify(range(BULK_FINDINGS, BULK_FIRST_FINDING_ID)))
      .run();
    const findingIds = range(BULK_FINDINGS, BULK_FIRST_FINDING_ID);
    await measure(
      `Finding のレビュアーの一括変更（${BULK_FINDINGS} 件、担当者）`,
      "/api/findings/bulk/assign-reviewer",
      { findingIds, reviewerUserId: 1 },
      "PUT",
    );
    await measure(
      `Finding の担当者の一括変更（${BULK_FINDINGS} 件）`,
      "/api/findings/bulk/assign",
      { findingIds, assignedUserId: 1 },
      "PUT",
      adminToken,
    );
    await measure(
      `Finding の一括削除（${BULK_FINDINGS} 件）`,
      "/api/findings/bulk/delete",
      { findingIds },
      "POST",
      adminToken,
    );
    await measure(
      `Finding の一括復元（${BULK_FINDINGS} 件）`,
      "/api/findings/bulk/restore",
      { findingIds },
      "POST",
      adminToken,
    );

    // 同期 CLI の取得。バージョンの記録は主キーの範囲、今のバージョンは id 順に読む
    await measure("同期: バージョンの記録（1 ページ、200 件）", "/api/sync/revisions?after=0");
    await measure(
      "同期: バージョンの記録（変更なしの定期取得）",
      "/api/sync/revisions?after=999999999",
    );
    await measure("同期: Finding の今のバージョン（1 ページ、100 件）", "/api/sync/findings");
    await measure(
      `同期: Finding の今のバージョン（ids で ${FINDINGS} 件）`,
      `/api/sync/findings?ids=${createdFindingIds.join(",")}`,
    );
    await measure("同期: ドメインの今のバージョン", "/api/sync/domains");
    // バージョンの記録を持たない種類は、全件を 500 件ずつ読み直す
    await measure("同期: 診断項目（1 ページ、500 件）", "/api/sync/test-items");
    await measure("同期: エンドポイント（1 ページ、500 件）", "/api/sync/endpoints");
    await measure("同期: 認可のセル（1 ページ、500 件）", "/api/sync/authz-cells");
    await measure("同期: 遷移フロー（全件）", "/api/sync/flows");
    await measure("同期: スキャン記録（全件）", "/api/sync/scan-runs");

    // 同期 CLI の全件の読み直し。変更の回数（/api/sync/stamps）が前の取得と違う種類だけを読む
    const measureAll = async (operation: string, run: () => Promise<unknown>) => {
      Object.assign(usage, { queries: 0, rowsRead: 0, rowsWritten: 0 });
      await run();
      measurements.push({ operation, status: 200, ...usage });
    };
    type SyncItem = { id: number; entityType?: string; entityId?: number };
    const readPages = async (kind: string, from = 0, query = "") => {
      const items: SyncItem[] = [];
      for (let after: number | null = from; after !== null; ) {
        const res = await request(kind, `/api/sync/${kind}?after=${after}${query}`);
        const page = (await res.json()) as { items: SyncItem[]; next: number | null };
        items.push(...page.items);
        after = page.next;
      }
      return items;
    };
    const readStamps = () => request("変更の回数", "/api/sync/stamps");
    const itemPath = `/api/test-items/${DOMAIN_1_FIRST_ITEM_ID}`;
    await measureAll("同期: 全種類の読み直し（変更の回数を返さないサーバーでの取得）", async () => {
      for (const kind of [...SYNC_ROW_KINDS, "templates"]) await readPages(kind);
      await request("ユーザー", "/api/users/options");
    });
    await readStamps();
    await measureAll("同期: 変更が無いときの読み直し（変更の回数だけを読む）", readStamps);
    await measure(
      "診断項目の進捗の変更（変更の回数を読んだ後の最初の変更）",
      itemPath,
      { progress: "WIP" },
      "PATCH",
    );
    await measure("診断項目の進捗の変更（2 回目）", itemPath, { progress: "COMPLETED" }, "PATCH");
    await measureAll("同期: 診断項目 1 件の変更の後の読み直し", async () => {
      await readStamps();
      await readPages("test-items");
    });
    await measureAll("同期: 認可のセル 1 件の送信（前後の取得を含む）", async () => {
      await readStamps();
      await request(
        "セル",
        "/api/authz/cells",
        { endpointId: 1, roleId: 1, expected: "ALLOW" },
        "PUT",
      );
      await readStamps();
      for (const kind of ["endpoints", "roles", "authz-cells"]) await readPages(kind);
    });

    // riskarm pull と push が呼ぶ API を、CLI の取得（packages/cli/src/sync/fetch.ts）と同じ順に呼ぶ。
    // 更新履歴の続きを読み、履歴に出た対象を ids で、前に読んだ ID より後の対象を新しい対象として読む。
    // 何かを読んだら履歴の続きを読み、新しい履歴が無くなるまで繰り返す
    const cursor = { revision: 0, maxIds: { findings: 0, templates: 0, domains: 0 } };
    const readRevisioned = async () => {
      for (let round = 0; ; round++) {
        const rows = await readPages("revisions", cursor.revision);
        if (round > 0 && rows.length === 0) return;
        cursor.revision = rows.at(-1)?.id ?? cursor.revision;
        let fetched = 0;
        for (const [kind, entity] of Object.entries(SYNC_SNAPSHOT_KINDS)) {
          const kindKey = kind as keyof typeof cursor.maxIds;
          const ids = [
            ...new Set(
              rows.filter((row) => row.entityType === entity).map((row) => row.entityId as number),
            ),
          ];
          for (let from = 0; from < ids.length; from += SYNC_SNAPSHOTS_MAX_LIMIT) {
            const chunk = ids.slice(from, from + SYNC_SNAPSHOTS_MAX_LIMIT);
            fetched += (await readPages(kind, 0, `&ids=${chunk.join(",")}`)).length;
          }
          const created = await readPages(kind, cursor.maxIds[kindKey]);
          fetched += created.length;
          for (const id of [...ids, ...created.map((item) => item.id)]) {
            cursor.maxIds[kindKey] = Math.max(cursor.maxIds[kindKey], id);
          }
        }
        if (fetched === 0) return;
      }
    };
    const pull = async (plainKinds: readonly string[]) => {
      await readStamps();
      await readRevisioned();
      for (const kind of plainKinds) await readPages(kind);
    };
    await measureAll("同期: 初回の取得（riskarm pull、全種類と更新履歴）", async () => {
      await pull([...SYNC_ROW_KINDS]);
      await request("ユーザー", "/api/users/options");
    });
    await measureAll("同期: 差分の取得（変更なし）", () => pull([]));
    // Finding は更新履歴を持つ種類なので、送信の前後とも全件を読み直さない
    await measureAll("同期: Finding 1 件の送信（前後の取得を含む）", async () => {
      await readRevisioned();
      await request(...saveFinding("Finding の保存", REVISIONS));
      await readRevisioned();
    });
    await request(...saveFinding("別の同期先からの Finding の保存", REVISIONS + 1));
    await measureAll("同期: 差分の取得（別の同期先から Finding 1 件を変更）", () => pull([]));
    // 同期 CLI の差分の取得（fetch.ts）。変更の回数が前の取得と違う種類だけを読む。
    // 診断項目は、ドメインごとの回数を返すサーバーでは、回数が変わったドメインだけを読む
    type Stamps = { stamps: Record<string, number>; testItemsByDomain?: Record<string, number> };
    const AUTHZ_ROWS = ["endpoints", "roles", "authz-cells"];
    let lastStamps: Stamps | undefined;
    const readDomainTestItems = async (domainId: string) => {
      for (let query = ""; ; ) {
        const res = await request("診断項目", `/api/sync/test-items?domainId=${domainId}${query}`);
        const page = (await res.json()) as { next: number | null; nextPerspectiveId?: number };
        if (page.next === null) return;
        query = `&after=${page.next}&afterPerspectiveId=${page.nextPerspectiveId}`;
      }
    };
    const pullChanged = async () => {
      const current = (await (await readStamps()).json()) as Stamps;
      await readRevisioned();
      const previous = lastStamps;
      lastStamps = current;
      if (!previous) return;
      const changed = (stamp: string) => current.stamps[stamp] !== previous.stamps[stamp];
      const authz = AUTHZ_ROWS.some(changed);
      const byDomain = current.testItemsByDomain;
      const before = previous.testItemsByDomain;
      for (const kind of SYNC_ROW_KINDS) {
        if (kind === "test-items" && byDomain && before) {
          for (const id of new Set([...Object.keys(byDomain), ...Object.keys(before)])) {
            if (byDomain[id] !== before[id]) await readDomainTestItems(id);
          }
        } else if (changed(kind) || (authz && AUTHZ_ROWS.includes(kind))) {
          await readPages(kind);
        }
      }
      if (changed("users")) await request("ユーザー", "/api/users/options");
    };
    await pullChanged();
    await measureAll("同期: 差分の取得（変更なし、変更の回数と更新履歴）", pullChanged);
    await measure("診断項目 1 件の変更", itemPath, { progress: "BLOCKED" }, "PATCH");
    await measureAll("同期: 診断項目 1 件の変更の後の差分の取得", pullChanged);
    await measure(
      "診断項目 300 件の一括変更",
      "/api/domains/1/test-items/bulk",
      { testItemIds: range(300, DOMAIN_1_FIRST_ITEM_ID), progress: "WIP" },
      "PUT",
    );
    await measureAll("同期: 診断項目 300 件の一括変更の後の差分の取得", pullChanged);

    // 一覧の一括削除と元に戻す操作。1 ページの最大件数（100 件）を指定する。
    // 前の計測に影響しないよう最後に行い、測る対象と同じ規模のドメイン 2 の行を使う
    const BULK = 100;
    const domain2EndpointIds = range(BULK, ENDPOINTS_PER_DOMAIN + 1);
    await pullChanged();
    for (const action of ["delete", "restore"]) {
      const name = `エンドポイントの一括${action === "delete" ? "削除" : "復元"}（${BULK} 件）`;
      await measure(
        name,
        `/api/endpoints/bulk/${action}`,
        { ids: domain2EndpointIds },
        "POST",
        adminToken,
      );
      await measureAll(`同期: ${name}の後の差分の取得`, pullChanged);
    }
    await proxy.env.DB.prepare(
      `INSERT INTO finding_templates (id, title, reproduction_steps, "references", attribute_ids)
       SELECT value, 'テンプレート ' || value, '[""]', '[]', '[1]' FROM json_each(?)`,
    )
      .bind(JSON.stringify(range(BULK)))
      .run();
    for (const action of ["delete", "restore"]) {
      await measure(
        `テンプレートの一括${action === "delete" ? "削除" : "復元"}（${BULK} 件、更新履歴を残す）`,
        `/api/templates/bulk/${action}`,
        { ids: range(BULK) },
        "POST",
        adminToken,
      );
    }
    for (const action of ["delete", "restore"]) {
      await measure(
        `診断観点の一括${action === "delete" ? "削除" : "復元"}（${PERSPECTIVES} 件）`,
        `/api/perspectives/bulk/${action}`,
        { ids: range(PERSPECTIVES) },
        "POST",
        adminToken,
      );
    }
    await measure(
      `スキャン記録の一括削除（${SCAN_RUNS_PER_DOMAIN} 件、ファイル ${SCAN_RUN_FILES} 件/記録）`,
      "/api/scan-runs/bulk/delete",
      { ids: range(SCAN_RUNS_PER_DOMAIN, SCAN_RUNS_PER_DOMAIN + 1) },
      "POST",
      adminToken,
    );
    await measure(
      `属性の一括削除（2 件、テンプレート ${BULK} 件と診断観点・ドメインから外す）`,
      "/api/attributes/bulk/delete",
      { ids: [1, 2] },
      "POST",
      adminToken,
    );
    for (const action of ["delete", "restore"]) {
      await measure(
        `ドメインの一括${action === "delete" ? "削除" : "復元"}（1 件、更新履歴を残す）`,
        `/api/domains/bulk/${action}`,
        { ids: [2] },
        "POST",
        adminToken,
      );
    }

    return measurements;
  } finally {
    await proxy.dispose();
  }
}

export function formatMarkdown(measurements: Measurement[]): string {
  return [
    `規模: 2 ドメイン × ${ENDPOINTS_PER_DOMAIN} エンドポイント × ${PERSPECTIVES} 診断観点、ロール ${ROLES_PER_DOMAIN} 件/ドメイン、スキャン記録 ${SCAN_RUNS_PER_DOMAIN} 件/ドメイン（対象 ${SCAN_RUN_ENDPOINTS} 件・ファイル ${SCAN_RUN_FILES} 件/記録）`,
    "",
    "| 操作 | クエリ数 | rows_read | rows_written |",
    "|---|---:|---:|---:|",
    ...measurements.map(
      (m) => `| ${m.operation} | ${m.queries} | ${m.rowsRead} | ${m.rowsWritten} |`,
    ),
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runD1UsageAudit()
    .then((measurements) => console.log(formatMarkdown(measurements)))
    .catch((err) => {
      console.error("[measure:d1] 失敗しました:", err);
      process.exit(1);
    });
}
