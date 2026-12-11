import type { RevisionEntity } from "@riskarm/shared";
import { SQL, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { revisions } from "../../db/schema";
import {
  fieldJson,
  jsonObjectOf,
  type RevisionField,
  type RevisionFieldKey,
  revisionTargets,
} from "./fields";

type Db = AppEnv["Variables"]["db"];

/**
 * この間隔のバージョンごとに全項目を残す。バージョンを組み立てるときに読む行がこの数を超えない
 * （全項目が MAX_FULL_REVISION_BYTES を超えて差分で残したバージョンの前は、次の全項目の行まで読む）
 */
export const FULL_REVISION_INTERVAL = 20;

/**
 * 全項目を残す行の JSON の大きさの見積もりの上限。D1 は値と行に加え、作る途中の文字列も 2,000,000 バイトまでにする。
 * 同じ行の他の列の分を空ける。見積もりが超えるバージョンは全項目の JSON を作らずに差分で残し、保存が失敗し続けないようにする
 */
export const MAX_FULL_REVISION_BYTES = 1_900_000;

/**
 * 項目の値を JSON にしたときの大きさの上限の式。文字列は制御文字が \u001b のように 6 バイトになるので 6 倍、
 * JSON の値は入れ子にしてもそのままの大きさで入る。キーと区切りの分を加える
 */
function jsonBytesBound(key: string, kind: RevisionField["kind"], value: SQL): SQL {
  const bytes = sql`coalesce(length(CAST(${value} AS BLOB)), 4)`;
  return kind === "value"
    ? sql`${bytes} * 6 + ${sql.raw(String(key.length + 6))}`
    : sql`${bytes} + ${sql.raw(String(key.length + 4))}`;
}

export interface RecordRevisionInput<E extends RevisionEntity> {
  entity: E;
  /** 更新する行の条件。更新文と同じものを渡す（version の一致を含む） */
  where: SQL | undefined;
  /** 更新後の値。更新文の set に渡す値か SQL の式。undefined の項目は変えないものとして扱う */
  next: Partial<Record<RevisionFieldKey<E>, unknown>>;
  /** 更新したユーザー。seed は SQL の式で渡す */
  userId: number | SQL;
  now: string;
}

/**
 * 新しい値を、今の値（fieldJson）と比べられる形の SQL にする。JSON の値は JSON の文字列にする。
 * SQL の式は対象の行の列を参照できるよう、対象の表を読む問い合わせの中で評価する
 */
function nextValueSql(kind: RevisionField["kind"], next: unknown): SQL {
  if (next instanceof SQL) return next;
  // NULL の列と null を比べるとき、'null' の文字列にすると違うと判定するので NULL のまま比べる
  if (kind === "value" || next === null) return sql`${next ?? null}`;
  return sql`${JSON.stringify(kind === "boolean" ? !!next : next)}`;
}

/** 今の値が新しい値と違うかの条件。JSON はどちらも json() で空白を除いた文字列で比べる（キーの順は保存した側と同じ） */
const differs = (kind: RevisionField["kind"], before: SQL, next: SQL) =>
  kind === "value" ? sql`${before} IS NOT ${next}` : sql`${before} IS NOT json(${next})`;

/**
 * 更新の前のバージョンを残す文。更新文と同じ batch で、更新文（と紐づけの置き換え）より前に置く。
 * 変わる項目の今の値だけを残す。バージョンが FULL_REVISION_INTERVAL の倍数なら全項目を残す
 * （全項目の JSON の大きさの見積もりが MAX_FULL_REVISION_BYTES を超えるバージョンは差分で残す）。
 * 変わる項目が無くても空の差分を残し、記録を始めたバージョンからバージョンの番号を途切れさせない（最も古いバージョンの判定に使う）。
 * 比較と読み取りは同じトランザクションの SQL で行うので、同時に保存されても残す値はずれない。
 * 一意制約の衝突は記録漏れなので、ON CONFLICT で無視せず失敗させる
 *
 * @example
 * await runBatch(db, [
 *   recordRevision(db, { entity: "template", where: eq(findingTemplates.id, id), next: merged, userId, now }),
 *   db.update(findingTemplates).set({ ...merged, version: sql`${findingTemplates.version} + 1` }).where(eq(findingTemplates.id, id)),
 * ]);
 */
export function recordRevision<E extends RevisionEntity>(db: Db, input: RecordRevisionInput<E>) {
  return db.insert(revisions).select(revisionSelectSql(input));
}

/**
 * recordRevision が revisions に入れる行の SELECT。列は revisions の定義の順に並べる。
 * seed のように文を SQL の文字列で書き出すときにも使い、記録の規則を 1 か所にする
 */
export function revisionSelectSql<E extends RevisionEntity>({
  entity,
  where,
  next,
  userId,
  now,
}: RecordRevisionInput<E>): SQL {
  const { table, fields } = revisionTargets[entity];
  const fieldMap: Record<string, RevisionField> = fields;
  const changes = Object.entries(next)
    .filter(([, nextValue]) => nextValue !== undefined)
    .map(([key, nextValue], index) => {
      const field = fieldMap[key];
      // キーは SQL に埋め込むので、項目の定義にあるものだけを受け付ける
      if (!field || !Object.hasOwn(fieldMap, key)) {
        throw new Error(`${entity} のバージョンに ${key} の項目はありません`);
      }
      return {
        key,
        field,
        nextValue,
        column: sql.raw(`before_${index}`),
        nextColumn: sql.raw(`next_${index}`),
      };
    });
  if (changes.length === 0 || !where) {
    throw new Error(`${entity} のバージョンを残す項目と更新する行の条件を指定してください`);
  }
  const interval = sql.raw(String(FULL_REVISION_INTERVAL));
  const wholeFields = Object.entries(fieldMap).map(([key, field], index) => ({
    key,
    field,
    column: sql.raw(`whole_${index}`),
  }));
  // 変わる項目の今の値は 1 回だけ読む（紐づけの副問い合わせは行を読むため）。
  // 副問い合わせを外側へ展開されると式が使う場所ごとに評価し直されるので、LIMIT -1 で展開させない。
  // 全項目はバージョンが間隔の倍数のときだけ読み、JSON にするかは大きさを見積もってから決める
  const current = sql`
    SELECT ${table.id} AS id, ${table.version} AS version,
      ${sql.join(
        changes.map(
          ({ field, column, nextValue, nextColumn }) =>
            sql`${fieldJson(field)} AS ${column}, ${nextValueSql(field.kind, nextValue)} AS ${nextColumn}`,
        ),
        sql`, `,
      )},
      ${sql.join(
        wholeFields.map(
          ({ field, column }) =>
            sql`CASE WHEN ${table.version} % ${interval} = 0 THEN ${fieldJson(field)} END AS ${column}`,
        ),
        sql`, `,
      )}
    FROM ${table}
    WHERE ${where}
    LIMIT -1`;
  // 副問い合わせの列は JSON の印を失うので、JSON の値は json() で戻してから入れ子にする
  const objectOfColumns = (
    columns: readonly { key: string; field: RevisionField; column: SQL }[],
  ) =>
    jsonObjectOf(
      columns.map(({ key, field, column }) => [
        key,
        field.kind === "value" ? column : sql`json(${column})`,
      ]),
    );
  const before = objectOfColumns(changes);
  const full = sql`(c.version % ${interval} = 0 AND ${sql.join(
    wholeFields.map(({ key, field, column }) => jsonBytesBound(key, field.kind, sql`c.${column}`)),
    sql` + `,
  )} <= ${sql.raw(String(MAX_FULL_REVISION_BYTES))})`;
  // CASE の END の後ろには空白を置く（wrangler の migration の分割は END, や END) を CASE の終わりとみなさない）
  // 変わらない項目のパスを渡して除く。変わる項目には存在しないパスを渡す（NULL を渡すと結果が NULL になる）
  const unchangedPaths = sql.join(
    changes.map(
      ({ key, field, column, nextColumn }) =>
        sql`CASE WHEN ${differs(field.kind, column, nextColumn)} THEN '$.__changed' ELSE ${sql.raw(`'$.${key}'`)} END `,
    ),
    sql`, `,
  );
  // drizzle は表の定義順にすべての列を並べるので、SELECT も同じ順にする（id は NULL で自動採番）。
  // SQLite は CASE の通る分岐だけを評価するので、全項目と紐づけは full の行のときだけ読む
  return sql`
    SELECT NULL, ${sql.raw(`'${entity}'`)}, s.id, s.version, s.full,
      CASE WHEN s.full THEN s.whole ELSE s.delta END ,
      (SELECT json_group_array(key) FROM json_each(s.delta)),
      ${userId}, ${now}
    FROM (
      SELECT c.id, c.version, ${full} AS full,
        CASE WHEN ${full} THEN ${objectOfColumns(wholeFields)} END AS whole,
        json_remove(${before}, ${unchangedPaths}) AS delta
      FROM (${current}) AS c
      LIMIT -1
    ) AS s
  `;
}
