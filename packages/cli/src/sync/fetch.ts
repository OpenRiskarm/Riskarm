import {
  type RevisionEntity,
  SYNC_SNAPSHOT_KINDS,
  SYNC_SNAPSHOTS_MAX_LIMIT,
  type SyncRevision,
  type SyncRevisionsResponse,
  type SyncRowsResponse,
  type SyncSnapshotKind,
  type SyncSnapshotsResponse,
  type SyncStampsResponse,
} from "@riskarm/shared";
import { stringify } from "yaml";
import { type QueryValue, type RiskarmApi, RiskarmApiError } from "../api";
import { AGENTS_FILE, AGENTS_FILE_PATH } from "./agents-file";
import { readBlobs, readMirrorTree, writeMirrorCommits } from "./git";
import { buildHistory, type EntitySnapshot, type FileChange, type PlannedCommit } from "./history";
import {
  type Kind,
  matchRecordPath,
  parseRecord,
  plainKinds,
  recordName,
  recordPath,
  renderRecord,
  revisionKinds,
} from "./kinds";

/** 同期の状態を置くファイル。同期先のコミットに含め、データと同時に確定する */
export const STATE_PATH = ".riskarm/state.json";
const GITATTRIBUTES_PATH = ".gitattributes";
/** サーバーの値と一致させるため、改行を変換させない */
const GITATTRIBUTES = "* -text\n";

const SYSTEM_AUTHOR = { name: "Riskarm", email: "riskarm@riskarm.invalid" };

/** 取得の間に保存が続いたときに、追加の記録を読む回数 */
const MAX_FETCH_ROUNDS = 5;

interface SyncState {
  /** 取得済みのバージョンの記録の通し番号 */
  cursor: number;
  /**
   * 種類ごとの、読んだことのある最も大きい ID。これより後の ID の対象を新しい対象として読む。
   * 同期先のファイルからは決められない（削除された対象のファイルは無いので、同じ行を毎回読み直すことになる）
   */
  maxIds?: Partial<Record<RevisionEntity, number>>;
  /** 種類ごとの変更の回数（GET /api/sync/stamps）。全件の読み直しでは、値が変わった種類だけを読む */
  stamps?: Record<string, number>;
  /** ドメインごとの診断項目の変更の回数。値が変わったドメインの診断項目だけを読む */
  testItemStamps?: Record<string, number>;
  /** stamps を読んだときの PLAIN_FORMAT */
  format?: number;
}

/**
 * バージョンの記録を持たない種類のファイルの作り方の番号。作り方（書式、作るファイルの組）を変えたら増やす。
 * サーバーの変更が無くても、次の全件の読み直しですべての種類を読み直す
 */
// 2: エンドポイントに assigneeUserId を加えた（列の追加は変更の回数を進めないので、番号で読み直す）
const PLAIN_FORMAT = 2;

/** 種類ごとと、診断項目のドメインごとの変更の回数。この API の無いサーバーでは undefined（すべての種類を読み直す） */
async function readStamps(api: RiskarmApi): Promise<SyncStampsResponse | undefined> {
  try {
    return await api.json<SyncStampsResponse>("GET", "/api/sync/stamps");
  } catch (error) {
    if (error instanceof RiskarmApiError && error.status === 404) return undefined;
    throw error;
  }
}

const entityKinds = Object.entries(SYNC_SNAPSHOT_KINDS) as [SyncSnapshotKind, RevisionEntity][];
const urlKindOf = Object.fromEntries(entityKinds.map(([url, entity]) => [entity, url])) as Record<
  RevisionEntity,
  SyncSnapshotKind
>;
const keyOf = (entity: RevisionEntity, id: number) => `${entity}/${id}`;

/** next が無くなるまで読む */
async function readAllPages<Item>(
  api: RiskarmApi,
  path: string,
  query: Record<string, QueryValue>,
): Promise<Item[]> {
  const items: Item[] = [];
  let cursor: Record<string, QueryValue> = {};
  for (;;) {
    const page = await api.json<{ items: Item[]; next: number | null; nextPerspectiveId?: number }>(
      "GET",
      path,
      { query: { ...query, ...cursor } },
    );
    items.push(...page.items);
    if (page.next === null) return items;
    // ドメインを指定した診断項目は、診断観点と ID の組で続きを読む
    cursor = { after: page.next, afterPerspectiveId: page.nextPerspectiveId };
  }
}

const readRevisions = (api: RiskarmApi, after: number) =>
  readAllPages<SyncRevisionsResponse["items"][number]>(api, "/api/sync/revisions", { after });

async function readSnapshots(
  api: RiskarmApi,
  entity: RevisionEntity,
  query: Record<string, QueryValue>,
): Promise<EntitySnapshot[]> {
  const items = await readAllPages<SyncSnapshotsResponse["items"][number]>(
    api,
    `/api/sync/${urlKindOf[entity]}`,
    query,
  );
  return items.map((item) => ({ ...item, entity }));
}

async function readSnapshotsByIds(api: RiskarmApi, entity: RevisionEntity, ids: number[]) {
  const snapshots: EntitySnapshot[] = [];
  for (let from = 0; from < ids.length; from += SYNC_SNAPSHOTS_MAX_LIMIT) {
    const chunk = ids.slice(from, from + SYNC_SNAPSHOTS_MAX_LIMIT);
    snapshots.push(...(await readSnapshots(api, entity, { ids: chunk.join(",") })));
  }
  return snapshots;
}

/** 同期先にある、バージョンを持つ対象のファイル */
interface MirrorIndex {
  /** 対象 → パスと blob の ID */
  files: Map<string, { path: string; blob: string }>;
  /** 種類ごとの最も大きい ID。これより後の ID の対象を新しい対象として読む */
  maxIds: Record<RevisionEntity, number>;
}

function indexMirror(tree: Map<string, string>): MirrorIndex {
  const files = new Map<string, { path: string; blob: string }>();
  const maxIds: Record<RevisionEntity, number> = { finding: 0, template: 0, domain: 0 };
  for (const [path, blob] of tree) {
    const match = matchRecordPath(path);
    if (!match || match.id === undefined || !(match.kind.name in revisionKinds)) continue;
    const entity = match.kind.name as RevisionEntity;
    files.set(keyOf(entity, match.id), { path, blob });
    maxIds[entity] = Math.max(maxIds[entity], match.id);
  }
  return { files, maxIds };
}

/**
 * バージョンの記録と、記録に出た対象・新しい対象の今のバージョンを読む。
 * 記録を読んだ後に保存された対象は、今のバージョンが記録より進む。今のバージョンを読んだ後に追加の記録を読み、
 * 新しい記録が無くなるまで繰り返して、記録と今のバージョンをそろえる
 */
async function readRevisioned(
  api: RiskarmApi,
  state: SyncState,
  index: MirrorIndex,
  /** テンプレートの一覧をすべて読む（削除されたテンプレートを見つける） */
  allTemplates: boolean,
) {
  const rows: SyncRevision[] = [];
  const snapshots = new Map<string, EntitySnapshot>();
  const maxIds = { ...index.maxIds };
  for (const [, entity] of entityKinds) {
    maxIds[entity] = Math.max(maxIds[entity], state.maxIds?.[entity] ?? 0);
  }
  let cursor = state.cursor;
  for (let round = 0; ; round++) {
    const newRows = await readRevisions(api, cursor);
    if (round > 0 && newRows.length === 0) break;
    if (round >= MAX_FETCH_ROUNDS) {
      throw new Error(
        "取得の間にサーバーで保存が続いたため、取得できませんでした。もう一度実行してください",
      );
    }
    rows.push(...newRows);
    cursor = newRows.at(-1)?.id ?? cursor;

    const fetched: EntitySnapshot[] = [];
    for (const [, entity] of entityKinds) {
      const ids = [
        ...new Set(newRows.filter((row) => row.entityType === entity).map((row) => row.entityId)),
      ];
      // 見えなくなった対象は返らないので、前に読んだ今のバージョンも除く
      for (const id of ids) snapshots.delete(keyOf(entity, id));
      fetched.push(...(await readSnapshotsByIds(api, entity, ids)));
      // 作成は更新履歴を残さないので、同期先に無い ID を読む。
      // 論理削除にする前に物理削除したテンプレートは記録ごと消えているので、全件の読み直しでは一覧をすべて読んで照合する
      const after = allTemplates && entity === "template" && round === 0 ? 0 : maxIds[entity];
      const created = await readSnapshots(api, entity, { after });
      fetched.push(...created);
      // 記録に出た ID は、削除済みで今のバージョンが返らなくても読んだものとする
      for (const id of [...ids, ...created.map((snapshot) => snapshot.id)]) {
        maxIds[entity] = Math.max(maxIds[entity], id);
      }
    }
    for (const snapshot of fetched) snapshots.set(keyOf(snapshot.entity, snapshot.id), snapshot);
    // ドメインの削除と復元は、配下の Finding に記録を残さない。読んであった配下の今のバージョンを除き、ドメインごとに読み直す
    // （削除されたドメインの配下は返らないので、同期先に配下だけが残ることがない）
    const toggledDomains = new Set(
      newRows
        .filter((row) => row.entityType === "domain" && row.changedFields.includes("deleted"))
        .map((row) => row.entityId),
    );
    for (const domainId of toggledDomains) {
      for (const [key, snapshot] of snapshots) {
        if (snapshot.entity === "finding" && snapshot.domainId === domainId) snapshots.delete(key);
      }
      const findings = await readSnapshots(api, "finding", { domainId });
      fetched.push(...findings);
      for (const snapshot of findings) snapshots.set(keyOf("finding", snapshot.id), snapshot);
    }
    // 何も読んでいなければ、そろえる対象が無い
    if (fetched.length === 0) break;
  }
  return { rows, snapshots: [...snapshots.values()], cursor, maxIds };
}

/** 担当者などの ID から名前を引くための一覧。同期先では読み取り専用 */
export const USERS_PATH = "users.yaml";

/** 診断項目を読み直すドメインが多くても、同時に送る要求はこの数まで */
const DOMAIN_READS_AT_ONCE = 4;

/**
 * バージョンの記録を持たない種類とユーザーの一覧のうち、変わったものの全件を読み、ファイルにする。
 * 変更の記録が無いので、読んだ内容を同期先と比べて変更と削除を見つける
 *
 * @param changed 変更の回数の名前（endpoints、users など）が、前の取得から変わったか
 * @param testItemDomains 診断項目を読むドメイン。undefined なら changed で診断項目のすべてを読むかを決める
 * @returns files は読んだ種類のファイル、covers はパスが読んだ種類のものか（files に無ければ削除された）
 */
async function readPlainFiles(
  api: RiskarmApi,
  changed: (stamp: string) => boolean,
  testItemDomains: Set<number> | undefined,
) {
  const files = new Map<string, string>();
  const rowsOf = new Map<string, SyncRowsResponse["items"]>();
  // 未設定のセルのファイルは、エンドポイントとロールの行から作る
  const authz = AUTHZ_KINDS.some((name) => changed(stampOf(name)));
  const byDomain = (kind: Kind) => kind.name === "testItem" && testItemDomains !== undefined;
  const read = new Set(
    plainKinds
      .filter(
        (kind) =>
          !byDomain(kind) &&
          (changed(kind.rows as string) || (authz && AUTHZ_KINDS.includes(kind.name))),
      )
      .map((kind) => kind.name),
  );
  const readRows = (kind: Kind, query: Record<string, QueryValue>) =>
    readAllPages<SyncRowsResponse["items"][number]>(api, `/api/sync/${kind.rows}`, query);
  const readDomainRows = async (kind: Kind, domainIds: number[]) => {
    const rows: SyncRowsResponse["items"] = [];
    for (let from = 0; from < domainIds.length; from += DOMAIN_READS_AT_ONCE) {
      const chunk = domainIds.slice(from, from + DOMAIN_READS_AT_ONCE);
      rows.push(
        ...(await Promise.all(chunk.map((domainId) => readRows(kind, { domainId })))).flat(),
      );
    }
    return rows;
  };
  for (const kind of plainKinds) {
    if (!read.has(kind.name) && !byDomain(kind)) continue;
    const rows = byDomain(kind)
      ? await readDomainRows(kind, [...(testItemDomains ?? [])])
      : await readRows(kind, { after: 0 });
    rowsOf.set(kind.name, rows);
    for (const { id, domainId, version, data } of rows) {
      // key を持つ種類の id は読む位置（rowid）なので、ファイルには書かない
      const record = { id: kind.key ? undefined : id, version, domainId, fields: data };
      files.set(
        recordPath(kind, { name: recordName(kind, record), domainId }),
        renderRecord(kind, { ...record, readOnly: data }),
      );
    }
  }
  if (authz) {
    completeAuthzCells(files, rowsOf.get("endpoint") ?? [], rowsOf.get("role") ?? []);
  }
  const users = changed("users");
  if (users) {
    const options = await api.json<{ id: number; label: string }[]>("GET", "/api/users/options");
    files.set(
      USERS_PATH,
      stringify(
        options
          .map(({ id, label }) => ({ id, username: label }))
          .sort((left, right) => left.id - right.id),
      ),
    );
  }
  const covers = (path: string) => {
    if (path === USERS_PATH) return users;
    const match = matchRecordPath(path);
    if (match && byDomain(match.kind)) return testItemDomains?.has(match.domainId as number);
    return match?.kind.rows !== undefined && read.has(match.kind.name);
  };
  return { files, covers };
}

/**
 * 診断項目の変更の回数が前の取得から変わったドメイン。前の回数が無い、サーバーが返さない（古いサーバー）、
 * ファイルの作り方が変わった場合は undefined（種類の回数で、診断項目のすべてを読むかを決める）
 */
function changedTestItemDomains(
  current: Record<string, number> | undefined,
  state: SyncState,
): Set<number> | undefined {
  const previous = state.testItemStamps;
  if (!current || !previous || state.format !== PLAIN_FORMAT) return undefined;
  // 前の取得の後に無くなったドメインも読み、残っているファイルを消す
  const ids = new Set([...Object.keys(current), ...Object.keys(previous)]);
  return new Set([...ids].filter((id) => current[id] !== previous[id]).map(Number));
}

const authzCellKind = plainKinds.find((kind) => kind.name === "authzCell") as Kind;
const AUTHZ_KINDS = ["endpoint", "role", "authzCell"];
const stampOf = (name: string) => plainKinds.find((kind) => kind.name === name)?.rows as string;

/**
 * 認可のセルのファイルを、認可マトリクスの画面に表示されるセルと同じ組にそろえる。サーバーは値を置いたセルの行だけを持つので、
 * 行の無いセルを未設定の値のファイルにし、分けていないエンドポイントの OTHER のファイルを除く。
 * authzSplit を返さないサーバーでは、OTHER を加えも除きもしない
 */
function completeAuthzCells(
  files: Map<string, string>,
  endpoints: SyncRowsResponse["items"],
  roles: SyncRowsResponse["items"],
): void {
  for (const endpoint of endpoints) {
    const split = endpoint.data.authzSplit;
    for (const role of roles) {
      if (role.domainId !== endpoint.domainId) continue;
      for (const target of ["OWN", "OTHER"]) {
        const fields = { endpointId: endpoint.id, roleId: role.id, target };
        const path = recordPath(authzCellKind, {
          name: recordName(authzCellKind, { fields }),
          domainId: endpoint.domainId,
        });
        if (target === "OTHER" && split !== true) {
          if (split === false) files.delete(path);
        } else if (!files.has(path)) {
          files.set(
            path,
            renderRecord(authzCellKind, {
              domainId: endpoint.domainId,
              fields: { ...fields, expected: null, actual: "UNVERIFIED", note: "" },
            }),
          );
        }
      }
    }
  }
}

export interface FetchOptions {
  /** バージョンを持たない種類とテンプレートの一覧を、すべて読み直す */
  full: boolean;
  /** 取得時刻（テスト用） */
  now?: () => Date;
}

export interface FetchResult {
  /** 同期先に書いたコミットの数 */
  commits: number;
  warnings: string[];
}

/**
 * サーバーの変更を読み、同期先（riskarm ブランチ）にコミットする。作業中のブランチと作業ツリーには触れない。
 * バージョンの記録 1 行を 1 コミットにし、それ以外の変更は取得ごとに 1 コミットにまとめる
 */
export async function fetchRemote(
  api: RiskarmApi,
  dir: string,
  { full, now = () => new Date() }: FetchOptions,
): Promise<FetchResult> {
  const tree = await readMirrorTree(dir);
  const stateBlob = tree.get(STATE_PATH);
  const state: SyncState = stateBlob
    ? JSON.parse((await readBlobs(dir, [stateBlob])).get(stateBlob) as string)
    : { cursor: 0 };
  const index = indexMirror(tree);

  // 行より先に読む。読んでいる間の変更は値を変えるので、次の取得で読み直す
  const response = full ? await readStamps(api) : undefined;
  const stamps = response?.stamps;
  const changed = (stamp: string) =>
    !stamps ||
    state.format !== PLAIN_FORMAT ||
    // サーバーが数えていない種類は、毎回読む
    !(stamp in stamps) ||
    stamps[stamp] !== state.stamps?.[stamp];
  const allTemplates = full && changed("templates");
  const { rows, snapshots, cursor, maxIds } = await readRevisioned(api, state, index, allTemplates);

  // 記録や今のバージョンを読んだ対象の、同期先のバージョン
  const touched = new Set([
    ...rows.map((row) => keyOf(row.entityType, row.entityId)),
    ...snapshots.map((snapshot) => keyOf(snapshot.entity, snapshot.id)),
  ]);
  const touchedFiles = [...touched].flatMap((key) => {
    const file = index.files.get(key);
    return file ? [{ key, ...file }] : [];
  });
  const blobs = await readBlobs(dir, [...new Set(touchedFiles.map((file) => file.blob))]);
  const existingByKey = new Map(
    touchedFiles.map(({ key, path, blob }) => {
      const entity = key.split("/")[0] as RevisionEntity;
      const { version } = parseRecord(revisionKinds[entity], blobs.get(blob) as string);
      if (version === undefined) {
        throw new Error(`同期先の ${path} に version がありません`);
      }
      return [key, { path, version }];
    }),
  );

  const history = buildHistory({
    rows,
    snapshots,
    existing: (entity, id) => existingByKey.get(keyOf(entity, id)),
  });

  const removed: FileChange[] = [];
  const plain: FileChange[] = [];
  if (full) {
    const { files, covers } = await readPlainFiles(
      api,
      changed,
      changedTestItemDomains(response?.testItemsByDomain, state),
    );
    for (const [path, content] of files) plain.push({ path, content });
    for (const path of tree.keys()) {
      if (covers(path) && !files.has(path)) removed.push({ path, delete: true });
    }
  }
  if (allTemplates) {
    // 一覧に無いテンプレートは削除された
    const listed = new Set(
      snapshots.filter((s) => s.entity === "template").map((s) => keyOf("template", s.id)),
    );
    for (const [key, file] of index.files) {
      if (key.startsWith("template/") && !listed.has(key)) {
        removed.push({ path: file.path, delete: true });
      }
    }
  }

  const fetchedAt = now().toISOString();
  const systemCommit = (date: string, message: string, changes: FileChange[]): PlannedCommit => ({
    author: SYSTEM_AUTHOR,
    date,
    message,
    changes,
  });
  const stateChange: FileChange = {
    path: STATE_PATH,
    content: `${JSON.stringify({
      cursor,
      maxIds,
      // 全件を読み直さない取得では、前に読んだ値を引き継ぐ
      ...(stamps
        ? { stamps, testItemStamps: response?.testItemsByDomain, format: PLAIN_FORMAT }
        : { stamps: state.stamps, testItemStamps: state.testItemStamps, format: state.format }),
    } satisfies SyncState)}\n`,
  };
  // 状態だけのコミットを作らないよう、記録のコミットがあれば最後のコミットに含める
  const lastCommit = history.commits.at(-1);
  const historyCommits = lastCommit
    ? [
        ...history.commits.slice(0, -1),
        { ...lastCommit, changes: [...lastCommit.changes, stateChange] },
      ]
    : [];
  const written = await writeMirrorCommits(
    dir,
    [
      // 記録より前の内容なので、最初の記録の日時にする
      systemCommit(rows[0]?.createdAt ?? fetchedAt, "取得: 履歴の無い内容\n", [
        { path: GITATTRIBUTES_PATH, content: GITATTRIBUTES },
        { path: AGENTS_FILE_PATH, content: AGENTS_FILE },
        ...history.baseline,
      ]),
      ...historyCommits,
      systemCommit(fetchedAt, "取得: 履歴を残さない変更\n", [
        ...plain,
        ...removed,
        ...(lastCommit ? [] : [stateChange]),
      ]),
    ],
    tree,
  );
  return { commits: written, warnings: history.warnings };
}
