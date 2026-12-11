import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { RiskarmApi } from "../api";
import { fetchRemote } from "./fetch";
import { NEW_FILE_FIELDS } from "./fields";
import {
  acquireLock,
  countLocalCommits,
  countPendingCommits,
  currentBranch,
  ensureRepository,
  type FastForwardResult,
  fastForwardToMirror,
  findSyncRoot,
  git,
  MIRROR_BRANCH,
  readTree,
  requireSyncRoot,
} from "./git";
import { kinds, recordPath, renderRecord } from "./kinds";
import {
  hasLeftoverStash,
  type MergedFile,
  mergeMirror,
  overlappingPaths,
  ROLES_REORDERED,
  reorderedRoles,
} from "./merge";
import {
  checkoutFromMirror,
  hasPlainChanges,
  isWithin,
  MOVE_ASIDE_STEPS,
  type PushOutcome,
  planPush,
  restoreSent,
  sendPushes,
} from "./push";

export interface SyncContext {
  api: RiskarmApi;
  /** 同期先のディレクトリ */
  dir: string;
  /** ユーザーに示す 1 行 */
  log: (line: string) => void;
}

/** 重なった変更を取り込む手順。pull と status が示す */
const RESOLVE_STEPS = "riskarm pull（編集中のファイルに Riskarm の変更を重ねます）";
/** ロールの並び順の変化だけで止めたときの手順 */
const REORDER_STEPS =
  "riskarm pull（Riskarm の並び順を取り込みます。その後、sortOrder を確かめてから riskarm push を実行します）";

/**
 * 作業用のブランチの上にいることを確かめる。同期先のブランチをチェックアウトしたまま取得すると、
 * チェックアウト中のブランチが進み、作業ツリーとの差がサーバーの変更の取り消しに見える
 */
async function requireWorkingBranch(dir: string): Promise<void> {
  const branch = await currentBranch(dir);
  if (branch === undefined) {
    throw new Error("ブランチをチェックアウトしてください（git switch main）");
  }
  if (branch === MIRROR_BRANCH) {
    throw new Error(
      `${MIRROR_BRANCH} ブランチは Riskarm の内容の写しです。git switch main で作業用のブランチに戻してください`,
    );
  }
}

/**
 * 作業中のブランチが取り込める状態かを確かめる。
 * ローカルのコミットがあると同期先を fast-forward で取り込めず、どのファイルが未送信かも判定できない
 */
async function requireSyncableBranch(dir: string): Promise<void> {
  await requireWorkingBranch(dir);
  const local = await countLocalCommits(dir);
  if (local > 0) {
    throw new Error(
      `ローカルに ${local} 件のコミットがあります。同期先ではコミットせず、変更は riskarm push で送信します。git reset --soft ${MIRROR_BRANCH} でコミットを取り消すと、変更を残したまま続けられます`,
    );
  }
}

async function withLock<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const release = await acquireLock(dir);
  try {
    return await run();
  } finally {
    await release();
  }
}

export interface PullResult {
  /** 同期先に書いたコミットの数 */
  commits: number;
  merge: "updated" | "up-to-date" | "blocked";
  /** Riskarm の変更を重ねた、編集中のファイルと、並び順が Riskarm で変わったロールのファイル。その表示 */
  merged: MergedFile[];
}

export interface PullOptions {
  /** 変更の履歴を持たない種類を読み直す（既定） */
  full?: boolean;
  /**
   * サーバーの変更と重なった編集中のファイルに、サーバーの変更を重ねる（既定）。
   * false なら重なったときに作業ツリーを変えない（watch の定期の取得。ユーザーが見ていない間にファイルを書き換えない）
   */
  merge?: boolean;
}

/** fetchAndMerge の指定。pushing は push の中の取り込み */
interface FetchAndMergeOptions {
  full: boolean;
  merge: boolean;
  pushing?: boolean;
}

/** 取得して作業中のブランチに取り込む。取り込めなかったときは理由と手順を示す。lock を取った後に呼ぶ */
async function fetchAndMerge(
  { api, dir, log }: SyncContext,
  options: FetchAndMergeOptions,
): Promise<PullResult> {
  await requireSyncableBranch(dir);
  if (await hasLeftoverStash(dir)) {
    log(
      "警告: 前回の取り込みが中断したので、編集の一部が git stash に残っています。git stash list で「riskarm: Riskarm の変更を取り込む前の編集」の番号 n を確かめ、git stash pop stash@{n} で戻してください",
    );
  }
  const { commits, warnings } = await fetchRemote(api, dir, options);
  for (const warning of warnings) log(`警告: ${warning}`);
  // 前の送信が取得の前に中断していたら、送信済みのファイルをサーバーの内容にする
  const { missing } = await restoreSent(dir, options.full);
  for (const path of missing) {
    log(
      `警告: 送信した ${path} が、取得した内容にありません。画面で保存された内容を確認してください`,
    );
  }
  let merged: PullResult["merged"] = [];
  let merge: FastForwardResult;
  /** watch で、Riskarm で変わっていないロールのファイルを、並び順の変化だけで止めたもの */
  let reordered: string[] = [];
  if (options.merge) {
    const result = await mergeMirror(dir, options.pushing);
    // ファイルは書き換えないが、push はこの実行で送らない
    const reorderedFiles = result.reordered.map((path) => ({
      path,
      held: true,
      message: ROLES_REORDERED,
    }));
    for (const { path, message } of reorderedFiles) log(`警告: ${path}（${message}）`);
    if (result.status === "markers") {
      log(
        `競合の印（<<<<<<<）を解消していないファイルに、Riskarm の変更が重なっています。作業ツリーは更新していません。印を解消してから、もう一度実行してください: ${result.paths.join("、")}`,
      );
      return { commits, merge: "blocked", merged: reorderedFiles };
    }
    for (const { path, message } of result.merged) log(`取り込み: ${path}（${message}）`);
    merged = [...result.merged, ...reorderedFiles];
    merge = result.ff;
  } else {
    // ロールの並び順の変化は、別のファイルの変更なので git では競合にならない。
    // 取り込むと、手元の sortOrder を決めたときの並び順が分からなくなる
    reordered = await reorderedRoles(dir);
    merge =
      reordered.length > 0
        ? { status: "blocked", reason: "modified", detail: "" }
        : await fastForwardToMirror(dir);
  }
  if (merge.status === "blocked") {
    const untracked = merge.reason === "untracked";
    // git の文面は英語なので、対象のファイルを示す。対象が分からないときだけ git の文面を示す。
    // 未追跡のファイルで止めたときは、移す手順の対象になる新しいファイルだけを示す
    const paths = await overlappingPaths(dir, options.merge || untracked);
    const reorderOnly = reordered.length > 0 && paths.every((path) => reordered.includes(path));
    const [reason, steps] = untracked
      ? ["取得する内容と同じ名前の、未追跡のファイルがあります。", MOVE_ASIDE_STEPS]
      : reorderOnly
        ? [
            "対象のロールが属するドメインで、ロールの並び順が Riskarm で変わりました。",
            REORDER_STEPS,
          ]
        : [
            "Riskarm の変更と、ローカルで変更したファイルが重なっています。",
            options.merge
              ? "git status で、競合を解消していないファイル（unmerged）を確かめてください"
              : RESOLVE_STEPS,
          ];
    log(`${reason}作業ツリーは更新していません。`);
    log(paths.length > 0 ? `対象のファイル: ${paths.join("、")}` : merge.detail);
    log(`次の手順で取り込めます: ${steps}`);
  }
  return { commits, merge: merge.status, merged };
}

/**
 * サーバーの変更を取得し、作業中のブランチに取り込む。空のディレクトリでは同期先を作る。
 * ローカルで変更したファイルは書き換えない
 *
 * @param options.full 変更の履歴を持たない種類を読み直す（既定）。watch の短い間隔の取得では false
 */
export async function pull(
  context: SyncContext,
  { full = true, merge = true }: PullOptions = {},
): Promise<PullResult> {
  // サブディレクトリから実行しても、同期先の最上位で動かす
  const dir = (await findSyncRoot(context.dir)) ?? context.dir;
  await ensureRepository(dir);
  const result = await withLock(dir, () => fetchAndMerge({ ...context, dir }, { full, merge }));
  if (result.merge === "updated") context.log("Riskarm の変更を取り込みました");
  if (result.merge === "up-to-date") context.log("変更はありません");
  return result;
}

export interface WatchOptions {
  /** バージョンの記録を読む間隔（秒） */
  interval: number;
  /** 変更の履歴を持たない種類を読み直す間隔（秒） */
  fullInterval: number;
  /** 中断の合図。次の取得を待つ間に止める */
  signal: AbortSignal;
}

/**
 * 動き続けて、定期的に取得する。送信はしない。
 * 取得の失敗（通信の失敗、ローカルのコミットなど）は内容を示して、次の間隔でやり直す。
 * 取り込めない状態と失敗は、前回と同じ表示の間は繰り返さない
 */
export async function watch(
  context: SyncContext,
  { interval, fullInterval, signal }: WatchOptions,
): Promise<void> {
  let lastFull = Number.NEGATIVE_INFINITY;
  let lastProblem: string | undefined;
  while (!signal.aborted) {
    const full = Date.now() - lastFull >= fullInterval * 1000;
    const lines: string[] = [];
    let problem = false;
    try {
      const result = await pull(
        { ...context, log: (line) => lines.push(line) },
        { full, merge: false },
      );
      if (full) lastFull = Date.now();
      problem = result.merge === "blocked";
    } catch (error) {
      lines.push(`取得に失敗しました: ${(error as Error).message}`);
      problem = true;
    }
    const shown = lines.join("\n");
    if (!problem || shown !== lastProblem) for (const line of lines) context.log(line);
    lastProblem = problem ? shown : undefined;
    // 取得の間に中断の合図があっても、待たずに止まる
    await sleep(interval * 1000, undefined, { signal }).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
  }
}

export interface PushOptions {
  /** 送信するパス（ファイルかディレクトリ）。空ならすべての変更 */
  paths: readonly string[];
  /** paths に指定した、削除したファイルを、サーバーからも削除する（ディレクトリの指定では削除しない） */
  delete: boolean;
}

const OUTCOME_LABEL: Record<PushOutcome["status"], string> = {
  sent: "送信",
  conflict: "競合",
  invalid: "検証エラー",
  failed: "失敗",
  skipped: "対象外",
  unchanged: "変更なし",
};

/**
 * ローカルの変更をサーバーに送信する。サーバーでも変更されたファイルと、検証に失敗したファイルは送信しない。
 * 送信の後に取得し直し、送信したファイルをサーバーの内容（正規化された値）に置き換える
 *
 * @returns ファイルごとの結果。送信しなかった理由を含む
 */
export async function push(context: SyncContext, options: PushOptions): Promise<PushOutcome[]> {
  const { api, log } = context;
  const dir = await requireSyncRoot(context.dir);
  const head = [...(await readTree(dir, "HEAD")).keys()];
  // パスは実行したディレクトリからの相対で受け取り、同期先の最上位からの相対にそろえる
  const paths = options.paths.map((path) => {
    const fromRoot = relative(dir, resolve(context.dir, path));
    if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`)) {
      throw new Error(`${path} は同期先（${dir}）の外です`);
    }
    const rooted = fromRoot.split(sep).join("/");
    // 削除したファイルとディレクトリは、取得した内容にあれば指定できる
    if (!existsSync(join(dir, rooted)) && !head.some((file) => isWithin(file, rooted))) {
      throw new Error(
        `${path} はありません。パスは実行したディレクトリ（${context.dir}）からの相対で指定します`,
      );
    }
    return rooted;
  });
  return withLock(dir, async () => {
    const rooted = { ...context, dir };
    // 最新の内容と比べて競合を判定する。重ならない変更は先に取り込む
    const { merged } = await fetchAndMerge(rooted, {
      full: await hasPlainChanges(dir),
      merge: true,
      pushing: true,
    });
    const plan = await planPush(dir, { ...options, paths });
    // 両方が同じ項目を変えたファイルなどは、内容を確かめてもらってから次の push で送る。
    // 項目が重ならずに重ねたファイルは、この実行で送る
    const heldFiles = merged.filter((file) => file.held);
    const heldSet = new Set(heldFiles.map(({ path }) => path));
    const held: PushOutcome[] = heldFiles
      .filter(({ path }) => paths.length === 0 || paths.some((prefix) => isWithin(path, prefix)))
      .map(({ path, message }) => ({
        path,
        status: "conflict",
        detail: `この実行では送信していません。${message}`,
      }));
    const sent = await sendPushes(
      api,
      dir,
      plan.pushes.filter((item) => !heldSet.has(item.path)),
    );
    const outcomes = [...plan.outcomes.filter((item) => !heldSet.has(item.path)), ...held, ...sent];
    // この後の取得や取り込みが失敗しても、何を送ったかが分かるよう先に示す
    for (const outcome of outcomes) {
      const from = outcome.status === "sent" && outcome.from ? `${outcome.from} → ` : "";
      log(`${OUTCOME_LABEL[outcome.status]}: ${from}${outcome.path}（${outcome.detail}）`);
    }
    // パスの書き間違いや、サブディレクトリからの相対パスの違いに気付けるようにする
    for (const path of plan.unmatched) log(`${path || "."} に変更はありません`);
    if (outcomes.length === 0 && plan.unmatched.length === 0) log("送信する変更はありません");

    // 送信済みで内容が同じファイルと、書式だけが違うファイルを、同期先の内容にする
    await checkoutFromMirror(dir, plan.synced);
    // 更新履歴を持たない種類の変更と、ほかの種類のファイルにも及ぶ削除（ドメインの削除で診断観点が、
    // テンプレートの削除で既定のテンプレートが変わる）を送ったときは、全件を読み直して確かめる
    const full = sent.some((outcome) =>
      outcome.status === "sent" ? outcome.plain || outcome.action === "delete" : outcome.plain,
    );
    if (sent.length > 0) {
      await fetchAndMerge(rooted, { full, merge: true, pushing: true });
    } else {
      await fastForwardToMirror(dir);
    }
    return outcomes;
  });
}

/**
 * 取得だけを行う（作業中のブランチには取り込まない）。status と diff が最新の同期先と比べるために使う
 *
 * @returns 同期先の最上位のディレクトリ
 */
async function fetchOnly({ api, dir: start, log }: SyncContext): Promise<string> {
  const dir = await requireSyncRoot(start);
  await requireWorkingBranch(dir);
  await withLock(dir, async () => {
    // バージョンの記録を持たない種類を編集しているときは、サーバーでも変更されていないかを確かめるために全件を読み直す
    const { warnings } = await fetchRemote(api, dir, { full: await hasPlainChanges(dir) });
    for (const warning of warnings) log(`警告: ${warning}`);
  });
  return dir;
}

/** ローカルで変更したファイルと、取り込んでいないサーバーの変更を示す */
export async function status(context: SyncContext): Promise<void> {
  const { log } = context;
  const dir = await fetchOnly(context);
  const changed = (await git(dir, ["status", "--porcelain", "--untracked-files=all"]))
    .toString()
    .trimEnd();
  log(changed ? `ローカルの変更:\n${changed}` : "ローカルの変更はありません");
  const pending = await countPendingCommits(dir);
  if (pending > 0) {
    log(`取り込んでいない Riskarm の変更が ${pending} 件あります。riskarm pull で取り込みます`);
    log(`ローカルの変更と重なるときの手順: ${RESOLVE_STEPS}`);
  }
}

/** 最新の同期先と作業ツリーの差分を、git diff の形で標準出力に出す */
export async function diff(context: SyncContext, paths: string[]): Promise<void> {
  await fetchOnly(context);
  await new Promise<void>((resolve, reject) => {
    // パスは実行したディレクトリからの相対で受け取るので、同じディレクトリで git を動かす
    const child = spawn("git", ["diff", MIRROR_BRANCH, "--", ...paths], {
      cwd: context.dir,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("close", (code, signal) =>
      // ページャを途中で閉じると、git は SIGPIPE で終わる
      code === 0 || signal === "SIGPIPE"
        ? resolve()
        : reject(new Error(`git diff が終了コード ${code ?? signal} で失敗しました`)),
    );
  });
}

export interface NewFileOptions {
  /** 種類の名前（finding、endpoint など） */
  kind: string;
  /** ドメインに属する種類の、所属するドメインの ID */
  domainId?: number;
  /** ファイル名（拡張子なし）。ドメインはディレクトリ名になる */
  name?: string;
}

/**
 * 新規のファイルを、主な項目を並べた内容で作る。サーバーには何も送らない（値を書いた後の riskarm push で作成する）
 *
 * @returns 作ったファイルのパス（同期先の最上位からの相対）
 */
export async function newFile(
  { dir: start, log }: Pick<SyncContext, "dir" | "log">,
  { kind: kindName, domainId, name = "new" }: NewFileOptions,
): Promise<string> {
  const dir = await requireSyncRoot(start);
  const kind = kinds.find((candidate) => candidate.name === kindName);
  const fields = NEW_FILE_FIELDS[kindName];
  if (!kind || !fields) {
    const reason =
      kindName === "testItem"
        ? "診断項目は riskarm api POST /api/domains/<ドメインのID>/test-items/expand か画面で作成します"
        : kindName === "authzCell"
          ? "認可のセルは、取得した domains/<ID>/authz/ のファイルを編集します"
          : `種類 ${kindName} はありません`;
    throw new Error(`${reason}。作成できる種類: ${Object.keys(NEW_FILE_FIELDS).join("、")}`);
  }
  const inDomain = kind.path.includes("{domainId}");
  if (!inDomain && domainId !== undefined) {
    throw new Error(
      `${kindName} はドメインに属さないので、--domain は指定できません${kindName === "perspective" ? "（ドメイン固有の診断観点は、ファイルの domainId に書きます）" : ""}`,
    );
  }
  if (inDomain && domainId === undefined) {
    throw new Error(`${kindName} はドメインに属します。--domain <ドメインのID> を指定してください`);
  }
  if (!/^[^/.\\][^/\\]*$/.test(name) || /^\d+$/.test(name)) {
    throw new Error(
      `名前 ${name} は使えません。数字だけの名前は取得したファイルに使います（new-login など、/ を含まない名前にしてください）`,
    );
  }
  const path = recordPath(kind, { name, domainId: inDomain ? domainId : undefined });
  if (existsSync(join(dir, path))) {
    throw new Error(`${path} は既にあります。別の名前を指定してください`);
  }
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), renderRecord(kind, { fields }));
  log(`${path} を作りました。値を書いてから riskarm push で送信します`);
  return path;
}
