import {
  type RevisionEntity,
  type SyncRevisionsResponse,
  syncRevisionsQuerySchema,
} from "@riskarm/shared";
import { eq, gt, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, findings, findingTemplates, revisions, users } from "../../db/schema";
import { zValidator } from "../../shared/validator";
import { revisionTargets } from "../revisions/fields";
import { syncVisible } from "./visibility";

const factory = createFactory<AppEnv>();

/** 行の対象が同期の API で見えるか（削除済みの対象の変更前の値は返さない） */
const targetVisible = sql<number>`CASE ${revisions.entityType}
  WHEN 'finding' THEN EXISTS (SELECT 1 FROM ${findings} WHERE ${findings.id} = ${revisions.entityId} AND ${syncVisible.finding})
  WHEN 'domain' THEN EXISTS (SELECT 1 FROM ${domains} WHERE ${domains.id} = ${revisions.entityId} AND ${syncVisible.domain})
  WHEN 'template' THEN EXISTS (SELECT 1 FROM ${findingTemplates} WHERE ${findingTemplates.id} = ${revisions.entityId} AND ${syncVisible.template})
  ELSE 1 END`;

/** 行の data（全項目の行ではバージョンの全項目）から、変わった項目の変更前の値だけを取り出して保存値の形式をそろえる */
function beforeOf(
  row: { id: number; entityType: RevisionEntity; entityId: number; changedFields: string[] },
  data: Record<string, unknown>,
) {
  const changed = Object.fromEntries(row.changedFields.map((key) => [key, data[key]]));
  const parsed = revisionTargets[row.entityType].schema.partial().safeParse(changed);
  if (!parsed.success) {
    throw new Error(
      `バージョンの記録 ${row.id}（${row.entityType} ${row.entityId}）の値が不正です: ${parsed.error.message}`,
      { cause: parsed.error },
    );
  }
  // スキーマが既定値で補った項目を含めない（変わっていない項目を変更前の値として重ねさせない）
  const values: Record<string, unknown> = parsed.data;
  return Object.fromEntries(row.changedFields.map((key) => [key, values[key]]));
}

/**
 * バージョンの記録を、対象をまたいで記録の順に返す（GET /api/sync/revisions）。主キーの範囲だけを読む。
 * 同期 CLI は今の全項目に before を新しい順に重ねて、各バージョンの内容を作る。
 * 削除済みの対象の行は、値（before）を返さず、変わった項目の名前・ユーザー・日時だけを返す
 * （同期先でファイルを削除するコミットの著者と日時にする）
 */
export const syncRevisionsHandler = factory.createHandlers(
  zValidator("query", syncRevisionsQuerySchema),
  async (c) => {
    const { after, limit } = c.req.valid("query");
    const rows = await c
      .get("db")
      .select({
        id: revisions.id,
        entityType: revisions.entityType,
        entityId: revisions.entityId,
        version: revisions.version,
        // 見えない対象の値は返さないので読まない（全項目の行は 1.9MB になり得る）
        data: sql<string | null>`CASE WHEN ${targetVisible} THEN ${revisions.data} END`,
        changedFields: revisions.changedFields,
        user: { id: users.id, username: users.username },
        createdAt: revisions.createdAt,
      })
      .from(revisions)
      .leftJoin(users, eq(users.id, revisions.userId))
      .where(gt(revisions.id, after))
      .orderBy(revisions.id)
      .limit(limit);

    return c.json<SyncRevisionsResponse>(
      {
        items: rows.map(({ data, version, ...row }) => ({
          ...row,
          // 行は変更前のバージョンなので、変更後のバージョンを返す
          version: version + 1,
          before: data === null ? null : beforeOf(row, JSON.parse(data)),
        })),
        next: rows.length === limit ? (rows.at(-1)?.id ?? null) : null,
      },
      200,
    );
  },
);
