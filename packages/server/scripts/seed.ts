import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  AuthzActual,
  AuthzExpectation,
  AuthzTarget,
  TestProgress,
  TestResult,
} from "@riskarm/shared";
import { hashPassword } from "../src/lib/crypto";
import { sampleLibrary } from "./seed-sample";
import { cwe, type SeedLibrary } from "./seed-types";

export type SeedOptions = {
  /**
   * 全ユーザー共通のパスワード。未指定ならコミット済み seed.sql と同じ既知の値。
   * workers.dev に公開するリモート環境では既知の値を使ってはいけない。
   */
  password?: string;
  /** 管理者と設定だけを入れる（本番の初期化用。サンプルの診断観点・テンプレート・ドメイン・Finding を入れない） */
  adminOnly?: boolean;
};

export async function generateSeedData(options: SeedOptions = {}) {
  const nowIso = new Date().toISOString();
  const password = options.password ?? "Password123!";

  const users = [
    { id: 1, username: "admin", passwordHash: await hashPassword(password), isAdmin: 1 },
    { id: 2, username: "engineer", passwordHash: await hashPassword(password), isAdmin: 0 },
    { id: 3, username: "reviewer", passwordHash: await hashPassword(password), isAdmin: 0 },
  ];

  const settings = {
    id: 1,
    reportTitle: "脆弱性診断結果_{{domain.name}}",
    notFoundPrefix: "[未検出]",
  };

  const { perspectives, templates } = sampleLibrary();

  const domains = [
    {
      id: 1,
      name: "Example Corp WebApp",
      description: "検証用コーポレートWebシステム",
      url: "https://example.com",
      startDate: nowIso.split("T")[0],
      endDate: new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0],
      surveyItems: JSON.stringify(["Webアプリケーション診断", "API診断"]),
      createdAt: nowIso,
      deleted: 0,
    },
  ];

  const findings = [
    {
      id: 1,
      domainId: 1,
      title: "SQLインジェクション脆弱性",
      status: "COMPLETED",
      notFound: 0,
      severity: "重大",
      feasibility: "高",
      riskLevel: "緊急",
      severityReason: "攻撃者は、データベースの情報の閲覧と改ざんが可能です。",
      feasibilityReason:
        "ログインせずに、ログイン API のパラメータに値を送るだけで攻撃が成立します。",
      description:
        "ログイン API のユーザー名の値が、SQL 文に文字列として連結されます。攻撃者は、パスワードを知らずにログインすることが可能です。",
      reproductionSteps: JSON.stringify([
        "ログイン画面のユーザー名に `' OR '1'='1` を入力し、パスワードに任意の値を入力してログインしてください。",
        "ログインに成功し、ログイン後の画面が表示されることを確認してください。",
      ]),
      solutions:
        "SQL 文はプレースホルダーを使って組み立て、利用者の入力を文字列として連結しません。",
      otherRemarks: "ログインせずに悪用できるため、早期の対応が必要です。",
      references: JSON.stringify([cwe(89)]),
      assignedUserId: 2,
      reviewerUserId: null,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      deleted: 0,
    },
  ];

  const endpoints = [
    {
      id: 1,
      domainId: 1,
      method: "POST",
      path: "/api/login",
      description: "ログイン",
      parameters: JSON.stringify([
        { name: "username", in: "body", required: true },
        { name: "password", in: "body", required: true },
      ]),
      source: "manual",
    },
    {
      id: 2,
      domainId: 1,
      method: "GET",
      path: "/search",
      description: "商品検索",
      parameters: JSON.stringify([{ name: "q", in: "query", required: false }]),
      source: "manual",
    },
    {
      id: 3,
      domainId: 1,
      method: "GET",
      path: "/api/users/{id}",
      description: "利用者情報の取得",
      parameters: JSON.stringify([{ name: "id", in: "path", required: true }]),
      source: "openapi",
    },
    {
      id: 4,
      domainId: 1,
      method: "PUT",
      path: "/api/users/{id}",
      description: "利用者情報の更新",
      parameters: JSON.stringify([
        { name: "id", in: "path", required: true },
        { name: "email", in: "body", required: false },
      ]),
      source: "openapi",
    },
    {
      id: 5,
      domainId: 1,
      method: "POST",
      path: "/api/files",
      description: "ファイルのアップロード",
      parameters: JSON.stringify([{ name: "file", in: "body", required: true }]),
      source: "openapi",
    },
  ];

  const findingLocations = [
    { id: 1, findingId: 1, endpointId: 1, parameter: "username", sortOrder: 0 },
  ];

  // 診断観点の id は seed-sample.ts で明示している
  const testItems: SeedTestItem[] = [
    {
      endpointId: 1,
      perspectiveId: 4,
      progress: "COMPLETED",
      result: "VULNERABLE",
      assigneeUserId: 2,
      note: "username に `' OR '1'='1` を入れるとログインできた。Finding #1 を作成済み。",
    },
    {
      endpointId: 2,
      perspectiveId: 1,
      progress: "WIP",
      result: "SUSPICIOUS",
      assigneeUserId: 2,
      note: "q の値が属性値に出力される。`\"` はエスケープされているが `'` は未確認。",
    },
    {
      endpointId: 2,
      perspectiveId: 4,
      progress: "COMPLETED",
      result: "PASSED",
      assigneeUserId: 2,
      note: "",
    },
    {
      endpointId: 3,
      perspectiveId: 10,
      progress: "WIP",
      result: "UNDETERMINED",
      assigneeUserId: 3,
      note: "",
    },
    {
      endpointId: 4,
      perspectiveId: 12,
      progress: "NOT_STARTED",
      result: "UNDETERMINED",
      assigneeUserId: null,
      note: "",
    },
    {
      endpointId: 5,
      perspectiveId: 19,
      progress: "BLOCKED",
      result: "UNDETERMINED",
      assigneeUserId: 3,
      note: "検証環境のアップロード先が未設定のため実施できない。",
    },
    {
      endpointId: 1,
      perspectiveId: 20,
      progress: "SKIPPED",
      result: "UNDETERMINED",
      assigneeUserId: null,
      note: "顧客の依頼により対象外。",
    },
    // 遷移フローの項目。診断観点は target が FLOW のもの
    {
      flowId: 1,
      perspectiveId: 69,
      progress: "WIP",
      result: "SUSPICIOUS",
      assigneeUserId: 2,
      note: "確認のメールのリンクを開かずに、利用者情報の取得の応答に変更後のメールアドレスが返った。確定前の値を表示しているだけかを開発者に確認中。",
    },
    {
      flowId: 1,
      perspectiveId: 71,
      progress: "NOT_STARTED",
      result: "UNDETERMINED",
      assigneeUserId: null,
      note: "",
    },
  ];

  // Finding 1 は診断項目（ログイン × SQL インジェクション）から作成した想定
  const findingTestItems = [{ findingId: 1, endpointId: 1, perspectiveId: 4 }];

  // サンプルのロールはすべてドメイン 1。認可セルはロール名で参照する
  const domainRoles = [
    { domainId: 1, name: "未ログイン", sortOrder: 0 },
    { domainId: 1, name: "一般利用者", sortOrder: 1 },
    { domainId: 1, name: "管理者", sortOrder: 2 },
  ];

  // 利用者情報の取得と更新は id で利用者を指定するので、他の利用者のデータの行に分ける
  const authzSplitEndpoints = [3, 4];

  const authzCells: SeedAuthzCell[] = [
    { endpointId: 3, roleName: "未ログイン", target: "OWN", expected: "DENY", actual: "DENY" },
    { endpointId: 3, roleName: "一般利用者", target: "OWN", expected: "ALLOW", actual: "ALLOW" },
    { endpointId: 3, roleName: "一般利用者", target: "OTHER", expected: "DENY", actual: "DENY" },
    { endpointId: 4, roleName: "未ログイン", target: "OWN", expected: "DENY", actual: "DENY" },
    { endpointId: 4, roleName: "一般利用者", target: "OWN", expected: "ALLOW", actual: "ALLOW" },
    { endpointId: 4, roleName: "一般利用者", target: "OTHER", expected: "DENY", actual: "ALLOW" },
    { endpointId: 4, roleName: "管理者", target: "OWN", expected: "ALLOW", actual: "UNVERIFIED" },
    { endpointId: 5, roleName: "未ログイン", target: "OWN", expected: "DENY", actual: "DENY" },
  ];

  // ステップのロールはロール名で参照する
  const flows: SeedFlow[] = [
    {
      id: 1,
      domainId: 1,
      name: "メールアドレスの変更",
      description:
        "利用者情報の画面でメールアドレスを変更し、新しいメールアドレスに届く確認のメールのリンクを開いて、変更を確定します。",
      steps: [
        { content: "ログインします。", endpointId: 1, roleName: "未ログイン" },
        {
          content: "利用者情報の画面で、現在のメールアドレスを確認します。",
          endpointId: 3,
          roleName: "一般利用者",
        },
        {
          content: "新しいメールアドレスを入力して更新します。",
          endpointId: 4,
          roleName: "一般利用者",
        },
        {
          content: "新しいメールアドレスに届いた確認のメールのリンクを開き、変更を確定します。",
          endpointId: null,
          roleName: null,
        },
      ],
    },
  ];

  if (options.adminOnly) {
    return {
      nowIso,
      users: users.slice(0, 1),
      settings,
      templates: [],
      perspectives: [],
      domains: [],
      endpoints: [],
      findings: [],
      findingLocations: [],
      testItems: [],
      findingTestItems: [],
      domainRoles: [],
      authzSplitEndpoints: [],
      authzCells: [],
      flows: [],
    };
  }
  return {
    nowIso,
    users,
    settings,
    templates,
    perspectives,
    domains,
    endpoints,
    findings,
    findingLocations,
    testItems,
    findingTestItems,
    domainRoles,
    authzSplitEndpoints,
    authzCells,
    flows,
  };
}

type SeedTestItem = ({ endpointId: number } | { flowId: number }) & {
  perspectiveId: number;
  progress: TestProgress;
  result: TestResult;
  assigneeUserId: number | null;
  note: string;
};

type SeedFlow = {
  id: number;
  domainId: number;
  name: string;
  description: string;
  steps: { content: string; endpointId: number | null; roleName: string | null }[];
};

type SeedAuthzCell = {
  endpointId: number;
  roleName: string;
  target: AuthzTarget;
  expected: AuthzExpectation | null;
  actual: AuthzActual;
};

/** `{ sql }` はリテラルにせずそのまま埋め込む式（別表の id を引くサブクエリなど） */
export type SqlValue = string | number | null | { sql: string };

export function sqlLiteral(value: SqlValue): string {
  if (value === null) return "NULL";
  if (typeof value === "number") return String(value);
  if (typeof value === "object") return value.sql;
  // seed.sql は 1 行 = 1 文で扱う（テストや生成物の確認が行単位）。改行は char(10) の連結で表す
  const quoted = `'${value.replace(/'/g, "''")}'`;
  return quoted.replace(/\r?\n/g, "' || char(10) || '");
}

type ConflictKey = {
  columns: string[];
  /** 部分 unique インデックスを対象にするときの条件 */
  where?: string;
  /** 既存の行では更新しない列 */
  keep?: string[];
};

/**
 * keepExisting なら既存の行を残し、それ以外は conflictKey が同じ行を seed の値で更新する。
 * INSERT OR REPLACE は行を削除して入れ直すため ON DELETE が発火する（CASCADE で子が消え、RESTRICT で失敗する）。
 * DO UPDATE が受け止めるのは conflictKey の衝突だけなので、主キー以外の一意制約がある表は
 * id を入れずにその一意キーを conflictKey にするか、関わる列を keep にする。
 * users は他の表が id で参照するため id で入れる（同じ名前で作り直したユーザーがいる DB では失敗する）。
 */
function insertRow(
  table: string,
  row: Record<string, SqlValue>,
  {
    conflictKey = { columns: ["id"] },
    keepExisting,
  }: { conflictKey?: ConflictKey; keepExisting: boolean },
): string {
  const columns = Object.keys(row);
  const updates = columns
    .filter(
      (column) => !conflictKey.columns.includes(column) && !conflictKey.keep?.includes(column),
    )
    .map((column) => `${quote(column)} = excluded.${quote(column)}`)
    .join(", ");
  const target = `(${conflictKey.columns.map(quote).join(", ")})${conflictKey.where ? ` WHERE ${conflictKey.where}` : ""}`;
  // 更新する列が無い（キーだけの行）ときも DO NOTHING にする
  const onConflict =
    keepExisting || updates === ""
      ? "ON CONFLICT DO NOTHING"
      : `ON CONFLICT${target} DO UPDATE SET ${updates}`;
  return `INSERT INTO ${table} (${columnList(row)}) VALUES (${valueList(row)}) ${onConflict};`;
}

export const quote = (column: string) => `\`${column}\``;
export const columnList = (row: Record<string, SqlValue>) => Object.keys(row).map(quote).join(", ");
export const valueList = (row: Record<string, SqlValue>) =>
  Object.values(row)
    .map((value) => sqlLiteral(value))
    .join(", ");

/**
 * 開発用に seed の値へ戻すとき、seed の Finding・テンプレート・ドメインの更新履歴を消す。
 * 内容と Finding のバージョンを seed の値に戻すので、残すとバージョンの番号が履歴と重なり、次の保存が一意制約で失敗する
 */
export function deleteSeedRevisions(data: Pick<SeedData, "findings" | "templates" | "domains">) {
  const ids = (rows: readonly { id: number }[]) => rows.map((row) => row.id).join(", ") || "NULL";
  return `DELETE FROM revisions WHERE (entity_type = 'finding' AND entity_id IN (${ids(data.findings)})) OR (entity_type = 'template' AND entity_id IN (${ids(data.templates)})) OR (entity_type = 'domain' AND entity_id IN (${ids(data.domains)}));`;
}

export function buildSqlStatements(
  data: Awaited<ReturnType<typeof generateSeedData>>,
  { keepExisting = false }: { keepExisting?: boolean } = {},
): string {
  // 運用中の DB に流すときは keepExisting で、既存の行（管理者のパスワード、報告書の設定、ユーザーが編集した診断観点マスタ）を上書きしない。
  // 外部キーの参照先を先に入れる（テンプレート → 診断観点、ドメイン → エンドポイント・ロール → 遷移フロー → 診断項目・認可セル）
  const now = data.nowIso;
  const row = (table: string, values: Record<string, SqlValue>, conflictKey?: ConflictKey) =>
    insertRow(table, values, { conflictKey, keepExisting });
  // 診断項目のドメインと認可セルのロールのドメインは、エンドポイントのドメインに揃える（API と同じ不変条件）
  const domainOfEndpoint = (endpointId: number) => {
    const endpoint = data.endpoints.find((e) => e.id === endpointId);
    if (!endpoint) throw new Error(`エンドポイント ${endpointId} が seed にありません`);
    return endpoint.domainId;
  };
  const domainOfFlow = (flowId: number) => {
    const flow = data.flows.find((f) => f.id === flowId);
    if (!flow) throw new Error(`遷移フロー ${flowId} が seed にありません`);
    return flow.domainId;
  };
  const roleIdByName = (domainId: number, name: string): SqlValue => ({
    sql: `(SELECT id FROM domain_roles WHERE domain_id = ${domainId} AND name = ${sqlLiteral(name)} AND deleted = 0)`,
  });

  return [
    ...(keepExisting ? [] : [deleteSeedRevisions(data)]),
    ...data.users.map((u) =>
      row("users", {
        id: u.id,
        username: u.username,
        password_hash: u.passwordHash,
        is_admin: u.isAdmin,
      }),
    ),
    row("settings", {
      id: data.settings.id,
      report_title: data.settings.reportTitle,
      not_found_prefix: data.settings.notFoundPrefix,
    }),
    ...masterRowsById(data, { keepExisting }),
    ...data.domains.map((d) =>
      row("domains", {
        id: d.id,
        name: d.name,
        description: d.description,
        url: d.url,
        start_date: d.startDate,
        end_date: d.endDate,
        survey_items: d.surveyItems,
        created_at: d.createdAt,
        deleted: d.deleted,
      }),
    ),
    ...data.endpoints.map((e) =>
      row(
        "endpoints",
        {
          id: e.id,
          domain_id: e.domainId,
          origin: "",
          method: e.method,
          path: e.path,
          description: e.description,
          parameters: e.parameters,
          source: e.source,
          version: 1,
          deleted: 0,
          created_at: now,
          updated_at: now,
        },
        // ユーザーが削除して同じキーで作り直していると、復活させたときに部分 unique インデックスに反する
        { columns: ["id"], keep: ["deleted"] },
      ),
    ),
    ...data.findings.map((f) =>
      row("findings", {
        id: f.id,
        domain_id: f.domainId,
        title: f.title,
        status: f.status,
        not_found: f.notFound,
        severity: f.severity,
        feasibility: f.feasibility,
        risk_level: f.riskLevel,
        severity_reason: f.severityReason,
        feasibility_reason: f.feasibilityReason,
        description: f.description,
        reproduction_steps: f.reproductionSteps,
        solutions: f.solutions,
        other_remarks: f.otherRemarks,
        references: f.references,
        assigned_user_id: f.assignedUserId,
        reviewer_user_id: f.reviewerUserId,
        version: f.version,
        created_at: f.createdAt,
        updated_at: f.updatedAt,
        deleted: f.deleted,
      }),
    ),
    ...data.findingLocations.map((l) =>
      row("finding_locations", {
        id: l.id,
        finding_id: l.findingId,
        endpoint_id: l.endpointId,
        parameter: l.parameter,
        sort_order: l.sortOrder,
      }),
    ),
    ...data.domainRoles.map((r) =>
      row(
        "domain_roles",
        {
          domain_id: r.domainId,
          name: r.name,
          sort_order: r.sortOrder,
          deleted: 0,
          created_at: now,
          updated_at: now,
        },
        { columns: ["domain_id", "name"], where: "deleted = 0" },
      ),
    ),
    ...data.flows.map((f) =>
      row("flows", {
        id: f.id,
        domain_id: f.domainId,
        name: f.name,
        description: f.description,
        version: 1,
        deleted: 0,
        created_at: now,
        updated_at: now,
      }),
    ),
    // ステップは API と同じく遷移フローごとに置き換える。ユーザーが編集した後に流しても重複しない
    ...data.flows.flatMap((f) => [
      `DELETE FROM flow_steps WHERE flow_id = ${f.id};`,
      ...f.steps.map((step, index) =>
        row("flow_steps", {
          flow_id: f.id,
          sort_order: index,
          content: step.content,
          endpoint_id: step.endpointId,
          role_id: step.roleName === null ? null : roleIdByName(f.domainId, step.roleName),
        }),
      ),
    ]),
    ...data.testItems.map((t) => {
      const target =
        "flowId" in t
          ? { domain_id: domainOfFlow(t.flowId), endpoint_id: null, flow_id: t.flowId }
          : { domain_id: domainOfEndpoint(t.endpointId), endpoint_id: t.endpointId, flow_id: null };
      const column = "flowId" in t ? "flow_id" : "endpoint_id";
      return row(
        "test_items",
        {
          ...target,
          perspective_id: t.perspectiveId,
          progress: t.progress,
          result: t.result,
          assignee_user_id: t.assigneeUserId,
          note: t.note,
          version: 1,
          deleted: 0,
          created_at: now,
          updated_at: now,
        },
        { columns: [column, "perspective_id"], where: `${column} IS NOT NULL` },
      );
    }),
    // 診断項目の id は採番に任せているので、エンドポイントと診断観点で引く
    ...data.findingTestItems.map((link) =>
      row(
        "finding_test_items",
        {
          finding_id: link.findingId,
          test_item_id: {
            sql: `(SELECT id FROM test_items WHERE endpoint_id = ${link.endpointId} AND perspective_id = ${link.perspectiveId})`,
          },
        },
        { columns: ["finding_id", "test_item_id"] },
      ),
    ),
    ...data.authzSplitEndpoints.map((endpointId) =>
      row("authz_split_endpoints", { endpoint_id: endpointId }, { columns: ["endpoint_id"] }),
    ),
    ...data.authzCells.map((cell) =>
      row(
        "authz_cells",
        {
          endpoint_id: cell.endpointId,
          role_id: roleIdByName(domainOfEndpoint(cell.endpointId), cell.roleName),
          target: cell.target,
          expected: cell.expected,
          actual: cell.actual,
          note: "",
          updated_at: now,
        },
        { columns: ["endpoint_id", "role_id", "target"] },
      ),
    ),
  ].join("\n");
}

export type SeedData = Awaited<ReturnType<typeof generateSeedData>>;

/**
 * 属性の id の JSON 配列を、属性の名前から引く式にする。属性の行は migration で入るので、DB ごとに id が違ってもよい。
 * 名前が DB に無い属性（ユーザーが削除した属性）は含めない
 */
function attributeIdsByName(names: readonly string[]): SqlValue {
  if (names.length === 0) return "[]";
  return {
    sql: `(SELECT json_group_array(id) FROM attributes WHERE name IN (${names.map(sqlLiteral).join(", ")}))`,
  };
}

export function templateColumns(t: SeedLibrary["templates"][number]) {
  return {
    title: t.title,
    category: t.category,
    attribute_ids: attributeIdsByName(t.attributes),
    description: t.description,
    severity: t.severity,
    feasibility: t.feasibility,
    risk_level: t.riskLevel,
    severity_reason: t.severityReason,
    feasibility_reason: t.feasibilityReason,
    solutions: t.solutions,
    other_remarks: t.otherRemarks,
    reproduction_steps: t.reproductionSteps,
    references: t.references,
  };
}

export function perspectiveColumns(p: SeedLibrary["perspectives"][number], now: string) {
  return {
    title: p.title,
    category: p.category,
    description: p.description,
    procedure: p.procedure,
    remediation: p.remediation,
    references: JSON.stringify(p.references),
    target: p.target ?? "ENDPOINT",
    applies_to_methods: JSON.stringify(p.appliesToMethods),
    attribute_ids: attributeIdsByName(p.attributes),
    sort_order: p.sortOrder,
    deleted: 0,
    created_at: now,
    updated_at: now,
  };
}

/** 開発用。id で照合し、seed の値に戻す（keepExisting なら既存の行を残す） */
export function masterRowsById(
  data: SeedLibrary & { nowIso: string },
  { keepExisting = false }: { keepExisting?: boolean } = {},
) {
  return [
    ...data.templates.map((t) =>
      insertRow("finding_templates", { id: t.id, ...templateColumns(t) }, { keepExisting }),
    ),
    ...data.perspectives.map((p) =>
      insertRow(
        "perspectives",
        {
          id: p.id,
          ...perspectiveColumns(p, data.nowIso),
          default_template_id: p.defaultTemplateId,
        },
        { keepExisting },
      ),
    ),
  ];
}

/**
 * 使い方:
 *   pnpm seed:sql                             … コミットする seed.sql（既知のパスワード）
 *   tsx scripts/seed.ts --out <x.remote.sql> [--admin-only]
 *                                             … リモート用。パスワードは環境変数か .env の SEED_PASSWORD
 */
async function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const out = outIndex >= 0 ? args[outIndex + 1] : "seed.sql";
  const adminOnly = args.includes("--admin-only");

  if (out === "seed.sql") {
    fs.writeFileSync(
      path.resolve(import.meta.dirname, "../seed.sql"),
      buildSqlStatements(await generateSeedData()),
      "utf8",
    );
    console.log("[Seed] SQL generated at: seed.sql");
    return;
  }
  // パスワードのハッシュを含むので、gitignore 済みの名前にしか書かない
  if (!out?.endsWith(".remote.sql")) {
    throw new Error(`--out には *.remote.sql を指定してください: ${out}`);
  }
  const envPath = path.resolve(import.meta.dirname, "../.env");
  if (!process.env.SEED_PASSWORD && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 16) {
    throw new Error(
      "SEED_PASSWORD（16 文字以上）を環境変数か .env に設定してください（既知のパスワードを公開環境に入れない）",
    );
  }

  const sql = buildSqlStatements(await generateSeedData({ password, adminOnly }), {
    keepExisting: adminOnly,
  });
  const outputPath = path.resolve(import.meta.dirname, "..", out);
  fs.writeFileSync(outputPath, sql, "utf8");
  console.log(`[Seed] SQL generated at: ${outputPath}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((err) => {
    console.error("[Seed] Error:", err);
    process.exit(1);
  });
}
