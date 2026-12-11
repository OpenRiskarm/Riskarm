import type { RevisionEntity, RevisionListItem } from "@riskarm/shared";
import { and, desc, eq, gte, lte, min, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { revisions, users } from "../../db/schema";
import { fieldJson, type RevisionField, revisionTargets, type StoredSnapshot } from "./fields";

type Db = AppEnv["Variables"]["db"];

const ofEntity = (entity: RevisionEntity, id: number) =>
  and(eq(revisions.entityType, entity), eq(revisions.entityId, id));

/**
 * バージョンの一覧（新しい順）と、組み立てられる最も古いバージョン。行の無い対象は undefined（今のバージョンだけ）。
 * 変わった項目の無い行（全項目を残すためだけの行）は一覧に出さない
 */
export async function loadRevisionItems(
  db: Db,
  entity: RevisionEntity,
  id: number,
): Promise<{ items: RevisionListItem[]; oldestVersion: number | undefined }> {
  const rows = await db
    .select({
      version: revisions.version,
      changedFields: revisions.changedFields,
      user: { id: users.id, username: users.username },
      createdAt: revisions.createdAt,
    })
    .from(revisions)
    .leftJoin(users, eq(users.id, revisions.userId))
    .where(ofEntity(entity, id))
    .orderBy(desc(revisions.version));
  return {
    items: rows
      .filter((row) => row.changedFields.length > 0)
      // 行は変更前のバージョンなので、一覧には変更後のバージョンを出す
      .map((row) => ({ ...row, version: row.version + 1 })),
    oldestVersion: rows.at(-1)?.version,
  };
}

/** 今のバージョンの番号と全項目。data は検証していない保存値 */
export interface CurrentSnapshot {
  id: number;
  version: number;
  data: Record<string, unknown>;
  /** extra に渡した列の値 */
  extra: Record<string, unknown>;
}

/**
 * 条件に合う対象の、今のバージョンの番号と全項目を id 順に読む。最新版は表そのもの。
 * D1 は作る途中の文字列も 2,000,000 バイトまでにするので、SQL で 1 つの JSON にせず、項目ごとに読んで組み立てる
 *
 * @param extra バージョンに残さない列を併せて読むときの、名前と列（名前はコードの定数だけを渡す。SQL に埋め込む）
 */
export async function loadCurrentSnapshots(
  db: Db,
  entity: RevisionEntity,
  { where, limit, extra = {} }: { where: SQL; limit: number; extra?: Record<string, SQLWrapper> },
): Promise<CurrentSnapshot[]> {
  const { table, fields } = revisionTargets[entity];
  const entries = Object.entries(fields as Record<string, RevisionField>);
  const extras = Object.entries(extra);
  const rows = await db.all<Record<string, unknown>>(
    sql`SELECT ${table.id} AS id, ${table.version} AS version, ${sql.join(
      [
        ...entries.map(
          ([, field], index) => sql`${fieldJson(field)} AS ${sql.raw(`field_${index}`)}`,
        ),
        ...extras.map(([, column], index) => sql`${column} AS ${sql.raw(`extra_${index}`)}`),
      ],
      sql`, `,
    )} FROM ${table} WHERE ${where} ORDER BY ${table.id} LIMIT ${limit}`,
  );
  return rows.map((row) => ({
    id: row.id as number,
    version: row.version as number,
    data: Object.fromEntries(
      entries.map(([key, field], index) => {
        const value = row[`field_${index}`];
        // 真偽・JSON の項目は JSON の文字列で返る
        return [key, field.kind === "value" ? value : JSON.parse(value as string)];
      }),
    ),
    extra: Object.fromEntries(extras.map(([key], index) => [key, row[`extra_${index}`]])),
  }));
}

/** 今のバージョンの番号と全項目。対象が無ければ undefined */
async function loadCurrentSnapshot(db: Db, entity: RevisionEntity, id: number) {
  const [current] = await loadCurrentSnapshots(db, entity, {
    where: sql`${revisionTargets[entity].table.id} = ${id}`,
    limit: 1,
  });
  return current;
}

/** バージョンを読む間に保存されて、今のバージョンが進み続けたときに読み直す回数 */
const MAX_SNAPSHOT_ATTEMPTS = 3;

/**
 * バージョン version の全項目を組み立てる。version 以上で最も小さい full の行（無ければ今の表）から始め、
 * version 以上の行を新しい順に当てる。読む行は FULL_REVISION_INTERVAL 以下
 * （全項目が大きすぎて差分で残したバージョンの前は、次の全項目の行か今の表まで読む）。
 * 記録を始める前のバージョン、今より新しいバージョン、読む間に削除された対象は undefined
 *
 * @param currentVersion 対象の今のバージョン（閲覧の権限を確かめたときに読んだもの）
 */
export async function loadRevisionSnapshot<E extends RevisionEntity>(
  db: Db,
  entity: E,
  id: number,
  version: number,
  currentVersion: number,
  attempt = 1,
): Promise<StoredSnapshot<E> | undefined> {
  if (version > currentVersion) return undefined;
  const nearestFull = sql`(SELECT min(${revisions.version}) FROM ${revisions} WHERE ${ofEntity(entity, id)} AND ${revisions.version} >= ${version} AND ${revisions.full} = 1)`;
  const [rows, [oldest]] = await Promise.all([
    db
      .select({ full: revisions.full, data: revisions.data })
      .from(revisions)
      .where(
        and(
          ofEntity(entity, id),
          gte(revisions.version, version),
          lte(revisions.version, sql`coalesce(${nearestFull}, ${currentVersion})`),
        ),
      )
      .orderBy(desc(revisions.version)),
    db
      .select({ version: min(revisions.version) })
      .from(revisions)
      .where(ofEntity(entity, id)),
  ]);
  if (version < (oldest?.version ?? currentVersion)) return undefined;

  const [newest, ...older] = rows;
  let snapshot: Record<string, unknown>;
  let deltas = rows;
  if (newest?.full) {
    // バージョンの行は書いた後に変わらないので、full の行から組み立てる範囲は保存と重なってもずれない
    snapshot = newest.data;
    deltas = older;
  } else {
    const current = await loadCurrentSnapshot(db, entity, id);
    // 閲覧の権限を確かめた後に行が無くなった
    if (!current) return undefined;
    // 行を読んだ後に保存されると、今の表は読んだ行より新しいバージョンになる。読み直して範囲をそろえる
    if (current.version !== currentVersion) {
      if (attempt >= MAX_SNAPSHOT_ATTEMPTS) {
        throw new Error(
          `${entity} ${id} のバージョン ${version} を、保存が続いたため組み立てられませんでした`,
        );
      }
      return loadRevisionSnapshot(db, entity, id, version, current.version, attempt + 1);
    }
    snapshot = current.data;
  }
  for (const delta of deltas) {
    snapshot = { ...snapshot, ...delta.data };
  }
  return revisionTargets[entity].schema.parse(snapshot) as StoredSnapshot<E>;
}
