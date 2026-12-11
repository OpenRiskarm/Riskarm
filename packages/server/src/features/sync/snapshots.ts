import {
  type RevisionEntity,
  SYNC_SNAPSHOT_KINDS,
  type SyncSnapshotKind,
  type SyncSnapshotsResponse,
  syncSnapshotsQuerySchema,
} from "@riskarm/shared";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, findings } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { revisionTargets } from "../revisions/fields";
import { loadCurrentSnapshots } from "../revisions/load";
import { syncVisible } from "./visibility";

const factory = createFactory<AppEnv>();

/** バージョンに残さないが、同期先で使う列 */
const extraColumns: Record<RevisionEntity, Record<string, SQLWrapper>> = {
  finding: { domainId: findings.domainId, createdAt: findings.createdAt },
  domain: { createdAt: domains.createdAt, reportConfigVersion: domains.reportConfigVersion },
  template: {},
};

/**
 * バージョンを持つ種類の、今のバージョンと全項目を id 順に返す（GET /api/sync/findings など）。
 * 一覧の API と違って件数を数えず、本文と紐づけも 1 回で返す
 */
export function syncSnapshotsHandler(kind: SyncSnapshotKind) {
  const entity = SYNC_SNAPSHOT_KINDS[kind];
  const { table, schema } = revisionTargets[entity];
  return factory.createHandlers(zValidator("query", syncSnapshotsQuerySchema), async (c) => {
    const { after, limit, ids, domainId } = c.req.valid("query");
    const conditions: SQL[] = [sql`${table.id} > ${after}`, syncVisible[entity]];
    if (ids) conditions.push(inJsonArray(table.id, ids));
    if (domainId !== undefined) {
      if (entity !== "finding") {
        return c.json({ error: "domainId は Finding だけに指定できます" }, 400);
      }
      conditions.push(sql`${findings.domainId} = ${domainId}`);
    }
    const rows = await loadCurrentSnapshots(c.get("db"), entity, {
      where: sql.join(conditions, sql` AND `),
      limit,
      extra: extraColumns[entity],
    });
    return c.json<SyncSnapshotsResponse>(
      {
        items: rows.map(({ id, version, data, extra }) => {
          // 記録を始める前の行に残る旧形式の値を、バージョンと同じ形式にそろえる
          const parsed = schema.safeParse(data);
          if (!parsed.success) {
            throw new Error(`${entity} ${id} の保存値が不正です: ${parsed.error.message}`, {
              cause: parsed.error,
            });
          }
          return { id, version, ...extra, data: parsed.data };
        }),
        next: rows.length === limit ? (rows.at(-1)?.id ?? null) : null,
      },
      200,
    );
  });
}
