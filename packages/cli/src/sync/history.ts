import {
  calculateRiskLevel,
  type Feasibility,
  type RevisionEntity,
  type Severity,
  type SyncRevision,
  type SyncSnapshot,
} from "@riskarm/shared";
import { recordPath, renderRecord, revisionKinds } from "./kinds";

/** ファイルの書き込みか削除。削除の path がディレクトリなら配下ごと削除する */
export type FileChange = { path: string; content: string } | { path: string; delete: true };

export interface PlannedCommit {
  author: { name: string; email: string };
  /** ISO 8601 */
  date: string;
  message: string;
  changes: FileChange[];
}

export type EntitySnapshot = SyncSnapshot & { entity: RevisionEntity };

export interface HistoryInput {
  /** 前回の取得より後のバージョンの記録（記録の順） */
  rows: SyncRevision[];
  /** rows に出た対象と新しい対象のうち、今見えるものの今のバージョン */
  snapshots: EntitySnapshot[];
  /** 同期先（riskarm ブランチ）にある対象のファイルと、そのバージョン。無ければ undefined */
  existing: (entity: RevisionEntity, id: number) => { path: string; version: number } | undefined;
}

const EMAIL_DOMAIN = "riskarm.invalid";

/** git の著者にする。名前に使えない記号を除く。削除されたユーザーは名前が残っていない */
export function authorOf(user: { username: string } | null) {
  const name = user ? user.username.replace(/[<>\r\n]/g, "").trim() || "unknown" : "deleted-user";
  return { name, email: `${name}@${EMAIL_DOMAIN}` };
}

/** バージョンの全項目をファイルにする。削除済みのバージョンはファイルを置かない */
function changeOf(
  { entity, id, domainId, createdAt }: EntitySnapshot,
  version: number,
  data: Record<string, unknown>,
): FileChange {
  const kind = revisionKinds[entity];
  const path = recordPath(kind, { name: String(id), domainId });
  if (data.deleted === true) return { path, delete: true };
  return {
    path,
    content: renderRecord(kind, {
      id,
      version,
      domainId,
      fields: data,
      readOnly: {
        createdAt,
        // サーバーも被害度と実現度から決めていて、バージョンの記録には残していない
        ...(entity === "finding" && {
          riskLevel: calculateRiskLevel(data.severity as Severity, data.feasibility as Feasibility),
        }),
      },
    }),
  };
}

/**
 * バージョンの記録と今のバージョンから、同期先に書くコミット列を作る。
 * サーバーの記録は変更前の値なので、今の全項目に変更前の値を新しい順に重ねて、各バージョンの内容を作る
 * （server の features/revisions/load.ts と同じ）。記録 1 行を、その変更をしたユーザーと日時の 1 コミットにする。
 *
 * @returns baseline は同期先に無かった対象の最初の内容（記録より前に 1 コミットにまとめる）
 * @throws 今のバージョンが記録より進んでいるとき（取得の間に保存された。追加の記録を読んでから呼び直す）
 */
export function buildHistory({ rows, snapshots, existing }: HistoryInput): {
  baseline: FileChange[];
  commits: PlannedCommit[];
  warnings: string[];
} {
  const keyOf = (entity: RevisionEntity, id: number) => `${entity}/${id}`;
  const rowsByKey = Map.groupBy(rows, (row) => keyOf(row.entityType, row.entityId));
  const snapshotByKey = new Map(snapshots.map((s) => [keyOf(s.entity, s.id), s]));
  const baseline: FileChange[] = [];
  const warnings: string[] = [];
  const changeByRow = new Map<number, FileChange>();

  for (const [key, snapshot] of snapshotByKey) {
    if (rowsByKey.has(key)) continue;
    // 記録の無い対象は、新しい対象か、復元されたドメインの配下
    if (existing(snapshot.entity, snapshot.id)?.version !== snapshot.version) {
      baseline.push(changeOf(snapshot, snapshot.version, snapshot.data));
    }
  }

  for (const [key, entityRows] of rowsByKey) {
    const first = entityRows[0] as SyncRevision;
    const last = entityRows.at(-1) as SyncRevision;
    const current = existing(first.entityType, first.entityId);
    const snapshot = snapshotByKey.get(key);
    if (!snapshot) {
      // 見えなくなった。削除の記録のコミットでファイルを削除する（その後の記録は、削除したユーザーのものとは限らない）。
      // 削除の記録が無い Finding は、ドメインが削除されている。ドメインのコミットが配下ごと削除する
      const deletion = entityRows.findLast((row) => row.changedFields.includes("deleted"));
      if (current && deletion) {
        const path =
          first.entityType === "domain" ? current.path.replace(/\/[^/]+$/, "") : current.path;
        changeByRow.set(deletion.id, { path, delete: true });
      }
      continue;
    }
    if (snapshot.version !== last.version) {
      throw new Error(
        `${key} の今のバージョン（v${snapshot.version}）が、読んだ記録（v${last.version}）より進んでいます`,
      );
    }
    const continuous = entityRows.every(
      (row, index) => row.before !== null && row.version === first.version + index,
    );
    if (!continuous || (current && current.version !== first.version - 1)) {
      warnings.push(
        `${key} は同期先のバージョン（${current ? `v${current.version}` : "なし"}）に続く記録がそろっていないため、今の内容（v${snapshot.version}）だけを取得しました`,
      );
      changeByRow.set(last.id, changeOf(snapshot, snapshot.version, snapshot.data));
      continue;
    }
    let state = snapshot.data;
    for (const row of entityRows.toReversed()) {
      changeByRow.set(row.id, changeOf(snapshot, row.version, state));
      state = { ...state, ...row.before };
    }
    if (!current && state.deleted !== true) {
      baseline.push(changeOf(snapshot, first.version - 1, state));
    }
  }

  const commits = rows.flatMap((row): PlannedCommit[] => {
    const change = changeByRow.get(row.id);
    if (!change) return [];
    const fields = row.changedFields.length > 0 ? `: ${row.changedFields.join(", ")}` : "";
    return [
      {
        author: authorOf(row.user),
        date: row.createdAt,
        message: `${row.entityType}/${row.entityId} v${row.version}${fields}\n\nRiskarm-Revision: ${row.id}\n`,
        changes: [change],
      },
    ];
  });
  return { baseline, commits, warnings };
}
