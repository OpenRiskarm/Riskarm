import {
  type AssigneeFilter,
  type ListResponse,
  NOT_FOUND_RISK_LEVEL,
  type RiskLevelFilter,
  riskLevelValues,
  type SortOrder,
  UNASSIGNED_ASSIGNEE,
} from "@riskarm/shared";
import { and, eq, isNull, or, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

export type ListQuery = { page: number; pageSize: number };

/** 条件に一致する総件数。LIMIT の前に数えるため、ページの各行に同じ値が入る */
export const totalCount = sql<number>`count(*) OVER()`.mapWith(Number);

/**
 * 1ページ分の行を取得して一覧の応答形にする。
 * `fetchRows` は `totalCount` を `total` として選択すること。
 * 範囲外のページでは行が無く総件数が分からないため、そのときだけ `countAll` で数え直す。
 */
export async function paginate<T extends { total: number }>(
  query: ListQuery,
  fetchRows: (window: { limit: number; offset: number }) => Promise<T[]>,
  countAll: () => Promise<number>,
): Promise<ListResponse<Omit<T, "total">>> {
  const offset = (query.page - 1) * query.pageSize;
  const rows = await fetchRows({ limit: query.pageSize, offset });
  const total = rows[0]?.total ?? (offset > 0 ? await countAll() : 0);
  const items = rows.map(({ total: _, ...item }) => item);
  return { items, total, page: query.page, pageSize: query.pageSize };
}

/** NULL はどちらの向きでも末尾（未設定の担当者などが先頭に来ないように） */
export function orderBy(expression: SQLWrapper, order: SortOrder): SQL {
  return sql`${expression} ${sql.raw(order === "desc" ? "DESC" : "ASC")} NULLS LAST`;
}

/** 文字列を大文字小文字の区別なく並べる（日本語は読み順にならず、コードポイント順） */
export function caseInsensitive(column: SQLWrapper): SQL {
  return sql`${column} COLLATE NOCASE`;
}

/**
 * 列挙値を `values` の並び順で並べるための式。配列に無い値は末尾。
 * 値は shared の定数なので、バインド数を増やさないよう SQL のリテラルとして埋め込む。
 */
export function rankSql(column: SQLWrapper, values: readonly string[]): SQL {
  const cases = values.map((value, index) => `WHEN '${value.replace(/'/g, "''")}' THEN ${index}`);
  return sql`CASE ${column} ${sql.raw(cases.join(" "))} ELSE ${sql.raw(String(values.length))} END`;
}

/**
 * q が空なら条件なし。部分一致で、英字だけ大文字・小文字を区別しない（SQLite の lower は ASCII だけを変える）。
 * D1 は LIKE のパターンを 50 バイトまでに制限し、日本語の長い語でエラーになるため、instr で照合する
 */
export function matchesAny(q: string | undefined, columns: SQLWrapper[]): SQL | undefined {
  if (!q) return undefined;
  return or(...columns.map((column) => sql`instr(lower(${column}), lower(${q})) > 0`));
}

/**
 * 危険度の意味順。未検出は危険度を持たないので、危険度のある行と混ざらないよう
 * 配列に無い値（rankSql の末尾）よりさらに後ろの順位にする。Finding とテンプレートの一覧で使う。
 */
export function riskRankSql(notFound: SQLWrapper, riskLevel: SQLWrapper): SQL {
  return sql`CASE WHEN ${notFound} THEN ${sql.raw(String(riskLevelValues.length + 1))} ELSE ${rankSql(riskLevel, riskLevelValues)} END`;
}

/**
 * 危険度の条件。未検出は危険度を持たないので「未検出」でだけ選び、ほかの値では除く。
 * Finding とテンプレートの一覧で使う
 */
export function riskLevelFilter(
  notFound: SQLWrapper,
  riskLevel: SQLWrapper,
  value: RiskLevelFilter | undefined,
): SQL | undefined {
  if (value === undefined) return undefined;
  if (value === NOT_FOUND_RISK_LEVEL) return sql`${notFound} = 1`;
  return and(sql`${notFound} = 0`, eq(riskLevel, value));
}

/** 一覧の担当者の条件（assigneeFilterSchema の値）。未割当は NULL の行 */
export function assigneeCondition(
  column: SQLiteColumn,
  filter: AssigneeFilter | undefined,
): SQL | undefined {
  if (filter === undefined) return undefined;
  return filter === UNASSIGNED_ASSIGNEE ? isNull(column) : eq(column, filter);
}
