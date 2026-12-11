import { existsSync } from "node:fs";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { SyncSnapshotsResponse } from "@riskarm/shared";
import type { RiskarmApi } from "../api";
import { AGENTS_FILE_PATH } from "./agents-file";
import { USERS_PATH } from "./fetch";
import { blobId, git, MIRROR_BRANCH, readBlobs, readMirrorTree, readTree } from "./git";
import { type Kind, kinds, matchRecordPath, parseRecord, recordName, recordPath } from "./kinds";
import { type PlannedRequest, pushers, ValidationError } from "./pushers";

/** 送信の対象になったファイルごとの結果 */
export type PushOutcome =
  /** 送信した。path は送信後のパス（新規のファイルは ID の名前に変わる） */
  | {
      path: string;
      status: "sent";
      detail: string;
      action: PlannedPush["action"];
      /** バージョンの記録を持たない種類。反映を確かめるには全件の読み直しが要る */
      plain: boolean;
      /** 作成で ID の名前に変わる前のパス */
      from?: string;
    }
  /** 送信しなかった、または失敗した。unchanged は項目の変更が無く、送るものが無かった */
  | {
      path: string;
      status: "conflict" | "invalid" | "failed" | "skipped" | "unchanged";
      detail: string;
      /** 一部を送信した後に失敗した、バージョンの記録を持たない種類。反映を確かめるには全件の読み直しが要る */
      plain?: boolean;
    };

/** 同期先が管理するパス。ローカルの変更として扱わない */
export const isInternalPath = (path: string) =>
  path.startsWith(".riskarm/") || [".gitattributes", AGENTS_FILE_PATH, USERS_PATH].includes(path);

/**
 * path が、送信するパスに指定した prefix（ファイルかディレクトリ）の中にあるか。
 * 空の prefix は同期先の最上位（riskarm push . など）で、すべてのパスを含む
 */
export function isWithin(path: string, prefix: string): boolean {
  const directory = prefix.replace(/\/+$/, "");
  return directory === "" || path === directory || path.startsWith(`${directory}/`);
}

/** まだ作成していないドメイン（数字でない名前のディレクトリ）の配下 */
const NEW_DOMAIN_CHILD = /^domains\/(?!\d+\/)[^/]+\/.+\//;

/** git stash pop などが残した競合の印。======= だけの行は Markdown の見出しの下線にも使うので、前後の印で判定する */
export const hasConflictMarkers = (content: string) =>
  /^<{7} /m.test(content) && /^>{7} /m.test(content);

/** Riskarm で削除されたファイルの扱い。ファイルから作成できない種類は、作り直しを案内しない */
export function deletedGuidance(kind: Kind | undefined): string {
  return kind?.key || kind?.name === "testItem" || !kind
    ? "不要なら削除してください"
    : kind.name === "domain"
      ? "不要なら削除してください。作り直すときは、domains/<数字でない名前>/domain.md に移して、id、version と編集不可の項目の行を削除してから riskarm push を実行します"
      : "不要なら削除してください。作り直すときは、数字でない名前（new-xss.md など）に変えて、id、version と編集不可の項目の行を削除してから riskarm push を実行します";
}

/** 取得する内容と同じ名前の未追跡のファイルを、取得できる状態にする手順 */
export const MOVE_ASIDE_STEPS =
  "このファイルを同期先の外に移してから riskarm pull を実行し、必要な変更を取得したファイルに書き直してください";

/**
 * key を持つ種類の新規のファイルが、決まった形の名前で、同じドメインの行を指していることを確かめる。
 * 名前の形が違うファイルや別のドメインのディレクトリのファイルは、取得したファイルと対応が付かず、
 * 送るたびにサーバーの値を上書きする
 */
function requireKeyTarget(
  kind: Kind,
  path: string,
  domainId: number | undefined,
  key: Record<string, unknown>,
  mirror: Map<string, string>,
): void {
  const canonical = recordPath(kind, { name: recordName(kind, { fields: key }), domainId });
  if (canonical !== path) {
    throw new ValidationError(`ファイル名を ${canonical.split("/").at(-1)} にしてください`);
  }
  for (const [field, parentName] of Object.entries(kind.keyParents ?? {})) {
    const parent = kinds.find((candidate) => candidate.name === parentName) as Kind;
    if (!mirror.has(recordPath(parent, { name: String(key[field]), domainId }))) {
      throw new ValidationError(
        `${KEY_PARENT_LABEL[parentName] ?? parentName} ${key[field]} がこのドメインにありません`,
      );
    }
  }
}

const KEY_PARENT_LABEL: Record<string, string> = { endpoint: "エンドポイント", role: "ロール" };

/** ロールのファイルで sortOrder を書いた（変えた）ときの、送る並び順 */
const roleOrder = (kind: Kind, fields: Record<string, unknown>, written: readonly string[]) =>
  kind.name === "role" && written.includes("sortOrder")
    ? { sortOrder: fields.sortOrder as number }
    : {};

/** 作業ツリーが HEAD と違うパス（未追跡を含む）。改名は削除と追加として扱う */
export async function changedPaths(dir: string): Promise<string[]> {
  const output = (
    await git(dir, ["status", "--porcelain", "-z", "--untracked-files=all", "--no-renames"])
  ).toString();
  // XY <path>\0。index から外したファイルは、削除と未追跡の 2 行になる
  return [
    ...new Set(
      output
        .split("\0")
        .filter(Boolean)
        .map((entry) => entry.slice(3)),
    ),
  ];
}

export async function readWorkingFile(dir: string, path: string): Promise<string | undefined> {
  try {
    return await readFile(join(dir, path), "utf8");
  } catch (error) {
    // git status は、入れ子のリポジトリやディレクトリへのリンクを 1 つのパスとして示す
    // ディレクトリがファイルに置き換わっていると ENOTDIR になる
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "EISDIR" || code === "ENOTDIR") return undefined;
    throw error;
  }
}

/**
 * ファイルの先頭の frontmatter に書いてある id。YAML として読めなくなったファイル（改行が CRLF になった、など）
 * からも読めるよう、行の形で探す。本文の「id: 1」の行は id として扱わない
 */
function frontmatterId(content: string): number | undefined {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1];
  const id = /^id:[ \t]*["']?(\d+)["']?[ \t]*\r?$/m.exec(frontmatter ?? "")?.[1];
  return id === undefined ? undefined : Number(id);
}

/**
 * ローカルの変更に、バージョンの記録を持たない種類のファイルがあるか。
 * あるときは、送信の前に全件を読み直して、サーバーでも変更されていないかを確かめる
 */
export async function hasPlainChanges(dir: string): Promise<boolean> {
  return (await changedPaths(dir)).some((path) => matchRecordPath(path)?.kind.rows !== undefined);
}

/** 送信する 1 ファイル。requests を順に送る */
interface PlannedPush {
  path: string;
  kind: Kind;
  action: "update" | "create" | "delete";
  id?: number;
  domainId?: number;
  /** 取得したときのバージョン */
  version?: number;
  requests: PlannedRequest[];
  /** ロールのファイルに書いた、送る並び順 */
  sortOrder?: number;
  /** 送る順。分割するエンドポイントは先（-1）、分割を解除するエンドポイントは後（1）に送る */
  rank?: number;
}

/**
 * ローカルの変更を、送信する要求か、送信しない理由にする。サーバーには何も送らない。
 * ローカルの変更は、作業ツリーが HEAD（取得した内容）とも同期先（サーバーの今の内容）とも違うファイル
 */
export async function planPush(
  dir: string,
  options: {
    /** 送信するパス（同期先の最上位からの相対）。空ならすべての変更 */
    paths: readonly string[];
    /** paths に指定した、削除されたファイルの削除を送る */
    delete: boolean;
  },
): Promise<{
  pushes: PlannedPush[];
  outcomes: PushOutcome[];
  synced: string[];
  /** 指定したパスのうち、変更のあるファイルが 1 つも無いもの */
  unmatched: string[];
}> {
  const [head, mirror] = await Promise.all([readTree(dir, "HEAD"), readTree(dir, MIRROR_BRANCH)]);
  const prefixes = options.paths.map((path) => path.replace(/\/+$/, ""));
  const selected = (path: string) =>
    prefixes.length === 0 || prefixes.some((prefix) => isWithin(path, prefix));
  const changed = await changedPaths(dir);
  const candidates = changed.filter((path) => !isInternalPath(path) && selected(path));
  // 削除は、削除するファイルのパスを指定したときだけ送る。ディレクトリの指定や指定なしで送ると、
  // 名前や場所を変えただけのファイルを削除しかねない
  const explicit = new Set(prefixes);
  // 取得した内容と、サーバーでも変わったファイルの今の内容
  const blobs = await readBlobs(dir, [
    ...new Set(
      candidates.flatMap((path) =>
        [head.get(path), mirror.get(path)].filter((id) => id !== undefined),
      ),
    ),
  ]);

  // 名前や場所を変えたファイルは、元のパスの削除に見える。パスを指定した削除でも送らないよう、
  // 取得した場所に無いのに id を書いてあるファイルを集める。送信するパスの指定や種類に関係なく、
  // 変更のあるすべてのファイルを調べる（移した先が指定の外や、別の種類のディレクトリのこともある）。
  // git が無視するファイルと、同期先の外に移したファイルは調べられない
  const movedIds = new Map<number, string>();
  for (const path of changed) {
    if (isInternalPath(path)) continue;
    const content = await readWorkingFile(dir, path);
    const id = content === undefined ? undefined : frontmatterId(content);
    if (content === undefined || id === undefined) continue;
    const match = matchRecordPath(path);
    // 同期先と同じ内容のファイルは、取得した内容（作成した直後で、まだ取り込めていないファイルなど）
    let inPlace = blobId(content) === mirror.get(path) || (head.has(path) && match?.id === id);
    if (inPlace && match) {
      try {
        // 同じ ID の別の種類のファイルを上に移したときは、その種類のファイルとして読めない
        parseRecord(match.kind, content);
      } catch {
        inPlace = false;
      }
    }
    if (!inPlace) movedIds.set(id, path);
  }

  const pushes: PlannedPush[] = [];
  const outcomes: PushOutcome[] = [];
  /** 内容がサーバーと同じになっているパス（送信済み、または書式だけの違い）。同期先の内容に置き換える */
  const synced: string[] = [];

  for (const path of candidates) {
    const content = await readWorkingFile(dir, path);
    const baseBlob = head.get(path);
    const mirrorBlob = mirror.get(path);
    // 前の送信が取り込みの前に中断したときなど、サーバーには反映済みのファイル
    if ((content === undefined ? undefined : blobId(content)) === mirrorBlob) {
      if (mirrorBlob !== undefined) synced.push(path);
      continue;
    }
    const match = matchRecordPath(path);
    if (!match) {
      outcomes.push({
        path,
        status: "skipped",
        detail: NEW_DOMAIN_CHILD.test(path)
          ? "新規のドメインの配下です。ドメインを作成した後の riskarm push で送信します"
          : "同期の対象ではないファイルです",
      });
      continue;
    }
    if (baseBlob !== mirrorBlob) {
      // 前の送信が取得の前に中断したとき、ファイルには取得したときのバージョンが残る。項目がサーバーと同じなら送信済み
      if (content !== undefined && mirrorBlob !== undefined) {
        try {
          const [local, remote] = [content, blobs.get(mirrorBlob) as string].map((text) =>
            parseRecord(match.kind, text),
          ) as [ReturnType<typeof parseRecord>, ReturnType<typeof parseRecord>];
          if (local.id === remote.id && isDeepStrictEqual(local.fields, remote.fields)) {
            synced.push(path);
            continue;
          }
        } catch {
          // 読めないファイルは、下の競合として示す（取り込んだ後の送信で、読めない理由を示す）
        }
      }
      outcomes.push({
        path,
        status: "conflict",
        detail:
          baseBlob === undefined
            ? // 未追跡のファイル。git stash では退避されないので、移す手順を示す
              `同じ名前のファイルが Riskarm にあります。${MOVE_ASIDE_STEPS}`
            : hasConflictMarkers(content ?? "")
              ? "競合の印（<<<<<<<）を解消してから、riskarm pull と riskarm push を実行してください"
              : "Riskarm でも変更されています。riskarm pull で編集に重ねてから送信してください",
      });
      continue;
    }
    const pusher = pushers[match.kind.name];
    if (!pusher) {
      outcomes.push({
        path,
        status: "skipped",
        detail: "この種類は送信できません（読み取り専用）",
      });
      continue;
    }
    try {
      if (content === undefined) {
        if ((match.id === undefined && match.key === undefined) || baseBlob === undefined) continue;
        const moved = match.id === undefined ? undefined : movedIds.get(match.id);
        if (moved) {
          throw new ValidationError(
            `同じ id のファイルが別の名前にあります（${moved}）。名前は ID で決まるので、元の名前に戻してください。不要な写しなら、削除するか同期先の外に移してください`,
          );
        }
        // 削除できない種類は、削除の指定の有無に関係なく理由を示す
        const request = pusher.remove(match.id);
        if (!options.delete || !explicit.has(path)) {
          outcomes.push({
            path,
            status: "skipped",
            detail: `ファイルが削除されています。Riskarm からも削除するには、同期先の最上位で riskarm push --delete ${path} を実行します。戻すには git restore を使います`,
          });
          continue;
        }
        pushes.push({
          path,
          kind: match.kind,
          action: "delete",
          id: match.id,
          domainId: match.domainId,
          requests: [request],
        });
        continue;
      }
      if (hasConflictMarkers(content)) {
        throw new ValidationError("競合の印（<<<<<<< など）が残っています。解消してください");
      }
      const local = parseRecord(match.kind, content);
      if (baseBlob === undefined) {
        if (match.id !== undefined) {
          throw new ValidationError(
            local.id !== undefined
              ? `Riskarm で削除されたファイルです。${deletedGuidance(match.kind)}`
              : "数字の名前は取得したファイルに使います。新規のファイルは数字でない名前（new-xss.md など）にしてください",
          );
        }
        const reserved = [
          ...(local.id !== undefined ? ["id"] : []),
          ...(local.version !== undefined ? ["version"] : []),
          ...Object.keys(local.readOnly),
        ];
        if (reserved.length > 0) {
          throw new ValidationError(
            `新規のファイルには ${reserved.join("、")} を書けません（Riskarm で設定されます）`,
          );
        }
        if (match.key) requireKeyTarget(match.kind, path, match.domainId, match.key, mirror);
        pushes.push({
          path,
          kind: match.kind,
          action: "create",
          domainId: match.domainId,
          requests: [
            pusher.create({ domainId: match.domainId, key: match.key, fields: local.fields }),
          ],
          ...roleOrder(match.kind, local.fields, Object.keys(local.fields)),
        });
        continue;
      }
      const base = parseRecord(match.kind, blobs.get(baseBlob) as string);
      const fixed = [
        ...(local.id !== base.id ? ["id"] : []),
        ...(local.version !== base.version ? ["version"] : []),
        ...match.kind.readOnly.filter(
          (key) => !isDeepStrictEqual(local.readOnly[key], base.readOnly[key]),
        ),
      ];
      if (fixed.length > 0) {
        throw new ValidationError(`${fixed.join("、")} は変更できません`);
      }
      // 行を消した項目は、値が無いので送れない（送らずに「送信した」と示さない）
      const missing = Object.keys(base.fields).filter((key) => !(key in local.fields));
      if (missing.length > 0) {
        throw new ValidationError(
          `${missing.join("、")} の行がありません。値を空にするには、行を残して空の値を書いてください`,
        );
      }
      const changed = Object.keys(local.fields).filter(
        (key) => !isDeepStrictEqual(local.fields[key], base.fields[key]),
      );
      if (changed.length === 0) {
        // 書式だけの違い。送るものが無いので、同期先の内容に戻す
        synced.push(path);
        outcomes.push({
          path,
          status: "unchanged",
          detail: "項目の変更はありません。取得したときの書式に戻しました",
        });
        continue;
      }
      pushes.push({
        path,
        kind: match.kind,
        action: "update",
        id: base.id,
        domainId: match.domainId,
        // 未設定の認可のセル（行が無い）は version の行が無い。0 を送り、先に保存されていれば競合にする
        version: base.version ?? (match.kind.key ? 0 : undefined),
        ...roleOrder(match.kind, local.fields, changed),
        ...(match.kind.name === "endpoint" &&
          changed.includes("authzSplit") && { rank: local.fields.authzSplit === true ? -1 : 1 }),
        requests: pusher.update({
          id: base.id,
          key: match.key,
          fields: local.fields,
          base: base.fields,
          changed,
        }),
      });
    } catch (error) {
      // 読めないファイルと検証の失敗は、他のファイルの送信を止めずにまとめて示す
      outcomes.push({ path, status: "invalid", detail: (error as Error).message });
    }
  }
  // 同じ送信で、分割と OTHER のセルの作成、分割の解除と Finding の発生箇所の変更を送れるようにする
  pushes.sort((left, right) => (left.rank ?? 0) - (right.rank ?? 0));
  // 分割を解除すると OTHER のセルのファイルは同期先から消える。作業ツリーに OTHER のセルの変更が残っていると
  // （送信の対象に指定していないファイルや、検証エラーのファイルを含む）取り込めなくなるので、解除を送らない
  for (const unsplit of pushes.filter((push) => push.rank === 1)) {
    const cells = changed.filter(
      (path) =>
        path.startsWith(`domains/${unsplit.domainId}/authz/${unsplit.id}-`) &&
        path.endsWith("-OTHER.md"),
    );
    const contents = await Promise.all(cells.map((path) => readWorkingFile(dir, path)));
    const pending = cells.filter(
      (path, index) =>
        contents[index] !== undefined && blobId(contents[index]) !== mirror.get(path),
    );
    if (pending.length === 0) continue;
    pushes.splice(pushes.indexOf(unsplit), 1);
    outcomes.push({
      path: unsplit.path,
      status: "invalid",
      detail: `OTHER のセルのファイル（${pending.join("、")}）に変更が残っているので、authzSplit を false にできません。セルを先に送信するか git restore で戻してから、もう一度 riskarm push を実行してください`,
    });
  }
  const unmatched = prefixes.filter(
    (prefix) => !changed.some((path) => !isInternalPath(path) && isWithin(path, prefix)),
  );
  return { pushes, outcomes, synced, unmatched };
}

/** ドメインの報告書の設定のバージョン。対象のバージョンが取得したときと同じ場合だけ返す */
async function readReportConfigVersion(api: RiskarmApi, push: PlannedPush): Promise<number> {
  const { items } = await api.json<SyncSnapshotsResponse>("GET", "/api/sync/domains", {
    query: { ids: String(push.id) },
  });
  const [current] = items;
  if (!current || current.version !== push.version || current.reportConfigVersion === undefined) {
    throw new Error("取得した後に Riskarm で変更されています。riskarm pull で取り込んでください");
  }
  return current.reportConfigVersion;
}

/**
 * 作成したファイルを ID の名前に改名する。次の送信で二重に作成しないよう、作成の応答の直後に呼ぶ。
 * ドメインはディレクトリごと改名する
 *
 * @returns replaceable は、改名後のパスのファイルが送信した内容で、サーバーの内容に置き換えてよいか
 */
async function renameCreated(
  dir: string,
  push: PlannedPush,
  id: number,
): Promise<{ path: string; replaceable: boolean }> {
  const newPath = recordPath(push.kind, { name: String(id), domainId: push.domainId });
  const isDirectoryRecord = dirname(newPath) !== dirname(push.path);
  const [from, to] = isDirectoryRecord
    ? [dirname(push.path), dirname(newPath)]
    : [push.path, newPath];
  // 同じ名前のファイルがあれば上書きしない。作成した内容はサーバーにあるので、新規のファイルだけを削除する。
  // 残したファイルは送信した内容ではないので、サーバーの内容に置き換えない
  const occupied = existsSync(join(dir, to));
  if (occupied) {
    await rm(join(dir, push.path));
  } else {
    await rename(join(dir, from), join(dir, to));
  }
  // git add してあった新規のファイルを index から外す
  await git(dir, ["rm", "--cached", "-r", "--quiet", "--ignore-unmatch", "--", from]);
  return { path: newPath, replaceable: !occupied };
}

/**
 * 1 ファイルの要求を順に送る。バージョンは、前の要求の応答の値を次の要求に渡す
 *
 * @returns path は送信後のパス（新規のファイルは ID の名前に改名する）。
 *   replaceable は、そのパスのファイルが送信した内容で、サーバーの内容に置き換えてよいか。
 *   error は、作成した後に続けて送った要求の失敗（作成は済んでいる）
 */
async function sendPush(
  api: RiskarmApi,
  dir: string,
  push: PlannedPush,
): Promise<{ path: string; replaceable: boolean; error?: string }> {
  let version = push.version;
  let created: { path: string; replaceable: boolean } | undefined;
  const requests = [...push.requests];
  for (let index = 0; index < requests.length; index++) {
    const request = requests[index] as PlannedRequest;
    let body = request.body;
    if (request.version === "record") {
      body = { ...body, version };
    } else if (request.version === "reportConfig") {
      body = { ...body, version: await readReportConfigVersion(api, { ...push, version }) };
    }
    let response: Record<string, unknown> | undefined;
    try {
      response = await api.json(request.method, request.path, { json: body });
    } catch (error) {
      if (index === 0) throw error;
      if (created) return { ...created, error: (error as Error).message };
      throw new Error(
        `${requests.length} 件の要求のうち ${index} 件を送信した後に失敗しました。riskarm pull で送信済みの内容を取り込んでから、残りを送信し直してください: ${(error as Error).message}`,
        { cause: error },
      );
    }
    const isCreation = index === 0 && push.action === "create";
    if ((request.version === "record" || isCreation) && typeof response?.version === "number") {
      version = response.version;
    }
    // key を持つ種類は、ファイル名が対象を決めるので改名しない
    if (isCreation && !push.kind.key) {
      if (typeof response?.id !== "number") {
        throw new Error("作成の応答に id がありません");
      }
      created = await renameCreated(dir, push, response.id);
      requests.push(...(request.after?.(response) ?? []));
    }
  }
  return created ?? { path: push.path, replaceable: true };
}

/** 送信したファイルの記録。送信の後の取得や取り込みが失敗しても、次の実行でサーバーの内容に置き換える */
const SENT_JOURNAL = "riskarm-sent.json";

interface SentEntry {
  /** 送信したときの作業ツリーの内容（blob の ID）。その後に編集されたファイルは置き換えない */
  blob: string;
  /** バージョンの記録を持たない種類。同期先に反映されるのは、全件を読み直した取得の後 */
  plain: boolean;
}

async function readJournal(dir: string): Promise<Record<string, SentEntry>> {
  try {
    return JSON.parse(await readFile(join(dir, ".git", SENT_JOURNAL), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

async function writeJournal(dir: string, journal: Record<string, SentEntry>): Promise<void> {
  const path = join(dir, ".git", SENT_JOURNAL);
  if (Object.keys(journal).length === 0) {
    await rm(path, { force: true });
  } else {
    await writeFile(path, JSON.stringify(journal));
  }
}

/**
 * 送信したファイルを、サーバーが保存した内容（同期先の内容）に置き換える。取得に成功した後に呼ぶ。
 * サーバーは値を正規化し、作成したファイルには ID とバージョンが付くので、置き換えるまでは同期先と一致しない
 *
 * @param full 直前の取得が、バージョンの記録を持たない種類を読み直したか
 */
export async function restoreSent(dir: string, full: boolean): Promise<{ missing: string[] }> {
  const journal = await readJournal(dir);
  const missing: string[] = [];
  if (Object.keys(journal).length === 0) return { missing };
  const [mirror, head] = await Promise.all([readMirrorTree(dir), readTree(dir, "HEAD")]);
  const restore: string[] = [];
  for (const [path, entry] of Object.entries(journal)) {
    // バージョンの記録を持たない種類が同期先に反映されるのは、全件を読み直した後。同期先が取得したときの内容のままなら、
    // 次の全件の読み直しまで待つ（その前に置き換えると、送信する前の内容に戻る）
    if (entry.plain && !full && mirror.get(path) === head.get(path)) continue;
    const content = await readWorkingFile(dir, path);
    if (content !== undefined && blobId(content) === entry.blob) {
      // 送信したのに取得した内容に無いファイルは、サーバーが別の場所に保存したか、すぐに削除された
      (mirror.has(path) ? restore : missing).push(path);
    }
    delete journal[path];
  }
  await checkoutFromMirror(dir, restore);
  await writeJournal(dir, journal);
  return { missing };
}

/** 作業ツリーと index のファイルを、同期先の内容にする */
export async function checkoutFromMirror(dir: string, paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  // パスの数が多くても引数の長さの上限を超えないよう、標準入力で渡す
  await git(
    dir,
    ["checkout", MIRROR_BRANCH, "--pathspec-from-file=-", "--pathspec-file-nul"],
    paths.join("\0"),
  );
}

const ACTION_LABEL = { update: "更新", create: "作成", delete: "削除" } as const;

const roleKind = kinds.find((kind) => kind.name === "role") as Kind;

/**
 * ロールの並び順を、ドメインごとに 1 回の要求で送る（並べ替えの API は、ドメインのロールすべての順を受け取る）。
 * 順は、同期先（サーバーの今の内容）のロールに、今回の作成と削除と、ファイルに書いた sortOrder を反映して決める。
 * 同じ sortOrder では、値を小さくしたファイルと新規のファイルを先、値を大きくしたファイルを後にする
 * （1 つのファイルに移す先のロールの値を書けば、そのロールの位置に移せる）
 *
 * @returns 並び順を送れなかったドメインの結果
 */
async function reorderRoles(
  api: RiskarmApi,
  dir: string,
  sent: readonly { push: PlannedPush; outcome: PushOutcome }[],
): Promise<PushOutcome[]> {
  // 送信に失敗したファイルの作成、削除、並び順は反映しない
  const rolePushes = sent.filter(
    ({ push, outcome }) => push.kind === roleKind && outcome.status === "sent",
  );
  const domainIds = new Set(
    rolePushes
      .filter(({ push }) => push.sortOrder !== undefined)
      .map(({ push }) => push.domainId as number),
  );
  if (domainIds.size === 0) return [];
  const mirror = await readTree(dir, MIRROR_BRANCH);
  const outcomes: PushOutcome[] = [];
  for (const domainId of domainIds) {
    const directory = `domains/${domainId}/roles`;
    try {
      const inDomain = rolePushes.filter(({ push }) => push.domainId === domainId);
      const blobIds = [...mirror]
        .filter(([path]) => matchRecordPath(path)?.kind === roleKind && path.startsWith(directory))
        .map(([, blob]) => blob);
      /** side は、同じ sortOrder のロールの中での位置。-1 が先、1 が後 */
      const roles = new Map<number, { sortOrder: number; side: number }>();
      for (const content of (await readBlobs(dir, blobIds)).values()) {
        const { id, fields } = parseRecord(roleKind, content);
        roles.set(id as number, { sortOrder: fields.sortOrder as number, side: 0 });
      }
      for (const { push, outcome } of inDomain) {
        const id = (push.id ?? matchRecordPath(outcome.path)?.id) as number;
        if (push.action === "delete") {
          roles.delete(id);
        } else if (push.sortOrder !== undefined) {
          const moved = push.sortOrder > (roles.get(id)?.sortOrder ?? Number.POSITIVE_INFINITY);
          roles.set(id, { sortOrder: push.sortOrder, side: moved ? 1 : -1 });
        } else if (push.action === "create") {
          // サーバーは、作成したロールを最後に置く
          roles.set(id, { sortOrder: Number.POSITIVE_INFINITY, side: 0 });
        }
      }
      const roleIds = [...roles]
        .sort(
          ([leftId, left], [rightId, right]) =>
            // 両方が最後（無限大）のときの差は NaN になり、次の条件で決まる
            left.sortOrder - right.sortOrder || left.side - right.side || leftId - rightId,
        )
        .map(([id]) => id);
      await api.json("PUT", `/api/domains/${domainId}/authz/roles/order`, { json: { roleIds } });
    } catch (error) {
      outcomes.push({
        path: directory,
        status: "failed",
        plain: true,
        detail: `並び順を送信できませんでした: ${(error as Error).message}。ファイルの sortOrder は取得した値に戻ります。書き直して送信し直してください`,
      });
    }
  }
  return outcomes;
}

/** 計画した要求を送る。失敗したファイルがあっても、残りのファイルを送る */
export async function sendPushes(
  api: RiskarmApi,
  dir: string,
  pushes: readonly PlannedPush[],
): Promise<PushOutcome[]> {
  const sent: { push: PlannedPush; outcome: PushOutcome }[] = [];
  const journal = await readJournal(dir);
  for (const push of pushes) {
    const plain = push.kind.rows !== undefined;
    let outcome: PushOutcome;
    try {
      const { path, replaceable, error } = await sendPush(api, dir, push);
      const content = replaceable ? await readWorkingFile(dir, path) : undefined;
      if (content !== undefined) {
        journal[path] = { blob: blobId(content), plain };
        await writeJournal(dir, journal);
      }
      outcome =
        error === undefined
          ? {
              path,
              status: "sent",
              detail: ACTION_LABEL[push.action],
              action: push.action,
              plain,
              ...(path !== push.path && { from: push.path }),
            }
          : {
              path,
              status: "failed",
              plain,
              detail: `作成しました（${push.path} → ${path}）。作成の後に送る項目の送信に失敗しました: ${error}。${path} を編集して送信し直してください`,
            };
    } catch (error) {
      outcome = { path: push.path, status: "failed", detail: (error as Error).message };
    }
    sent.push({ push, outcome });
  }
  return [...sent.map(({ outcome }) => outcome), ...(await reorderRoles(api, dir, sent))];
}
