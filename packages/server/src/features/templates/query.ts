import { and, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { findingTemplates } from "../../db/schema";

type Db = AppEnv["Variables"]["db"];

/** column のテンプレートが削除されていないこと。主キーで 1 行ずつ引く相関サブクエリにする */
export function activeTemplateExists(column: SQLWrapper): SQL {
  return sql`EXISTS (SELECT 1 FROM ${findingTemplates} WHERE ${findingTemplates.id} = ${column} AND ${findingTemplates.deleted} = 0)`;
}

/** column のテンプレートの id。削除済みなら null（未設定として扱い、復元すれば戻る） */
export function activeTemplateId(column: SQLWrapper): SQL<number | null> {
  return sql<number | null>`CASE WHEN ${activeTemplateExists(column)} THEN ${column} END`;
}

/** 診断観点の既定のテンプレートに設定できるか。未設定（null）は設定できる */
export async function isSelectableTemplate(db: Db, id: number | null | undefined) {
  if (id === null || id === undefined) return true;
  const row = await db
    .select({ id: findingTemplates.id })
    .from(findingTemplates)
    .where(and(eq(findingTemplates.id, id), eq(findingTemplates.deleted, false)))
    .get();
  return row !== undefined;
}
