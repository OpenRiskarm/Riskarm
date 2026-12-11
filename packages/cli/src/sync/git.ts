import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { FileChange, PlannedCommit } from "./history";

/** サーバーの写しを置くブランチ。CLI だけが書き、チェックアウトしない */
export const MIRROR_BRANCH = "riskarm";
const MIRROR_REF = `refs/heads/${MIRROR_BRANCH}`;
const LOCK_FILE = "riskarm.lock";

export class GitError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly exitCode: number | string | undefined,
    readonly stderr: string,
  ) {
    super(`git ${args.join(" ")} が失敗しました（終了コード ${exitCode}）: ${stderr.trim()}`);
    this.name = "GitError";
  }
}

/** git を実行して標準出力を返す。失敗は標準エラーを含む GitError にする */
export function git(
  cwd: string,
  args: readonly string[],
  input?: string | Buffer,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      args as string[],
      // 言語の設定で文面が変わらないようにする。出力はファイルの内容を含むので上限を大きくする
      { cwd, encoding: "buffer", maxBuffer: 1024 ** 3, env: { ...process.env, LC_ALL: "C" } },
      (error, stdout, stderr) => {
        if (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code !== "ENOENT") {
            reject(new GitError(args, code, stderr.toString()));
          } else if (!existsSync(cwd)) {
            // 実行するディレクトリが無いときも ENOENT になる
            reject(new Error(`ディレクトリ ${cwd} がありません`, { cause: error }));
          } else {
            reject(
              new Error("git が見つかりません。git をインストールしてください", { cause: error }),
            );
          }
        } else {
          resolve(stdout);
        }
      },
    );
    // git が標準入力を読み終える前に終了すると EPIPE になる。失敗は上の callback が git の文面で報告する
    child.stdin?.on("error", () => {});
    if (input !== undefined) child.stdin?.end(input);
  });
}

const gitText = async (cwd: string, args: readonly string[]) =>
  (await git(cwd, args)).toString().trim();

/** 終了コードで結果を返すコマンド（rev-parse --verify など）の成否 */
async function gitSucceeds(cwd: string, args: readonly string[]): Promise<boolean> {
  try {
    await git(cwd, args);
    return true;
  } catch (error) {
    if (error instanceof GitError) return false;
    throw error;
  }
}

export const mirrorExists = (dir: string) =>
  gitSucceeds(dir, ["rev-parse", "--verify", "--quiet", MIRROR_REF]);

/**
 * 同期先のディレクトリを git リポジトリにする。作成済みならそのまま使う。
 * 同期先ではないリポジトリ（コミットがあり、riskarm ブランチが無い）では、作業中の内容を書き換えないよう止める
 */
export async function ensureRepository(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  const isRepository =
    (await gitSucceeds(dir, ["rev-parse", "--show-prefix"])) &&
    (await gitText(dir, ["rev-parse", "--show-prefix"])) === "";
  if (!isRepository) {
    const files = (await readdir(dir)).filter((name) => name !== ".env");
    if (files.length > 0) {
      throw new Error(
        `${dir} は空ではありません。空のディレクトリ（.env だけは置けます）で実行してください`,
      );
    }
    await git(dir, ["init", "--quiet", "--initial-branch=main", "--object-format=sha1"]);
    // 改行を変換すると、サーバーの値と一致しなくなる
    await git(dir, ["config", "core.autocrlf", "false"]);
    // 接続先とトークンを書いた .env を、新規のファイルとして扱わない
    await appendFile(join(dir, ".git", "info", "exclude"), ".env\n");
    return;
  }
  // 同期先の内容が変わったかを blob の ID（SHA-1）で比べる
  if ((await gitText(dir, ["rev-parse", "--show-object-format"])) !== "sha1") {
    throw new Error(
      `${dir} は SHA-1 ではない形式の git リポジトリです。空のディレクトリで riskarm pull を実行してください`,
    );
  }
  const hasCommits = await gitSucceeds(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  if (hasCommits && !(await mirrorExists(dir))) {
    throw new Error(
      `${dir} は同期先ではない git リポジトリです。空のディレクトリか、riskarm pull で作成したディレクトリで実行してください`,
    );
  }
}

/**
 * 同期先のリポジトリの最上位のディレクトリ。dir が同期先の中（サブディレクトリを含む）でなければ undefined。
 * 同期先ではないリポジトリの中の空のディレクトリは、新しい同期先にできるので undefined を返す
 */
export async function findSyncRoot(dir: string): Promise<string | undefined> {
  if (!existsSync(dir) || !(await gitSucceeds(dir, ["rev-parse", "--show-toplevel"]))) {
    return undefined;
  }
  const root = await gitText(dir, ["rev-parse", "--show-toplevel"]);
  return (await mirrorExists(root)) ? root : undefined;
}

/** 同期先のリポジトリの最上位のディレクトリ（pull 以外のコマンド用） */
export async function requireSyncRoot(dir: string): Promise<string> {
  const root = await findSyncRoot(dir);
  if (!root) {
    throw new Error(`${dir} は同期先ではありません。先に riskarm pull を実行してください`);
  }
  return root;
}

/**
 * 同時に 2 つの取得や送信が動かないようにする。終了時に release を呼ぶ
 *
 * @throws 他の実行が動いているとき
 */
/** 他の実行（watch の定期の取得など）が終わるのを待つ時間 */
const LOCK_WAIT_MS = 60_000;

export async function acquireLock(dir: string): Promise<() => Promise<void>> {
  const path = join(dir, ".git", LOCK_FILE);
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      await writeFile(path, `${process.pid}\n`, { flag: "wx" });
      return () => rm(path, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      // 中断した実行はロックを残す。書いてあるプロセスが動いていなければ外して取り直す
      const owner = Number((await readFile(path, "utf8").catch(() => "")).trim());
      if (Number.isInteger(owner) && owner > 0 && !isProcessAlive(owner)) {
        await rm(path, { force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `他の riskarm の実行（プロセス ${owner}）が終わりません。動いていなければ ${path} を削除してください`,
          { cause: error },
        );
      }
      await sleep(200);
    }
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM は、他のユーザーのプロセスが動いている
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** git の blob の ID（SHA-1）。内容が同期先と同じかを、ファイルを読まずに比べる */
export function blobId(content: string): string {
  const data = Buffer.from(content);
  return createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
}

/** コミットのファイルの一覧。パス → blob の ID。コミットが無ければ空 */
export async function readTree(dir: string, revision: string): Promise<Map<string, string>> {
  const tree = new Map<string, string>();
  if (!(await gitSucceeds(dir, ["rev-parse", "--verify", "--quiet", revision]))) return tree;
  const output = (await git(dir, ["ls-tree", "-r", "-z", revision])).toString();
  for (const entry of output.split("\0")) {
    if (!entry) continue;
    // <mode> blob <id>\t<path>
    const [info, path] = entry.split("\t") as [string, string];
    tree.set(path, info.split(" ")[2] as string);
  }
  return tree;
}

/** 同期先（riskarm ブランチ）のファイルの一覧。ブランチが無ければ空 */
export const readMirrorTree = (dir: string) => readTree(dir, MIRROR_REF);

/** blob の内容をまとめて読む（git cat-file --batch を 1 回だけ起動する） */
export async function readBlobs(dir: string, ids: readonly string[]): Promise<Map<string, string>> {
  const contents = new Map<string, string>();
  if (ids.length === 0) return contents;
  const output = await git(dir, ["cat-file", "--batch"], `${ids.join("\n")}\n`);
  let offset = 0;
  for (const id of ids) {
    // <id> blob <size>\n<内容>\n
    const headerEnd = output.indexOf(0x0a, offset);
    const header = output.subarray(offset, headerEnd).toString();
    const size = Number(header.split(" ")[2]);
    if (!header.startsWith(id) || Number.isNaN(size)) {
      throw new Error(`同期先のファイルを読めません: ${header}`);
    }
    contents.set(id, output.subarray(headerEnd + 1, headerEnd + 1 + size).toString());
    offset = headerEnd + 1 + size + 1;
  }
  return contents;
}

const COMMITTER = "Riskarm <riskarm@riskarm.invalid>";

/** fast-import の data コマンド。長さはバイト数で渡す */
function dataCommand(text: string): Buffer {
  const data = Buffer.from(text);
  return Buffer.concat([Buffer.from(`data ${data.length}\n`), data, Buffer.from("\n")]);
}

/** 変更のうち、同期先の内容を実際に変えるものだけを残し、tree を変更後の状態にする */
function effectiveChanges(changes: readonly FileChange[], tree: Map<string, string>): FileChange[] {
  const effective: FileChange[] = [];
  for (const change of changes) {
    if ("delete" in change) {
      const paths = [...tree.keys()].filter(
        (path) => path === change.path || path.startsWith(`${change.path}/`),
      );
      if (paths.length === 0) continue;
      for (const path of paths) tree.delete(path);
    } else {
      const id = blobId(change.content);
      if (tree.get(change.path) === id) continue;
      tree.set(change.path, id);
    }
    effective.push(change);
  }
  return effective;
}

/**
 * コミット列を同期先（riskarm ブランチ）に書く。内容を変えないコミットは書かない。
 * git fast-import は最後まで成功したときだけブランチを進めるので、途中で失敗しても同期先は元のまま残る
 *
 * @param tree 同期先のファイルの一覧（readMirrorTree）。書いた後の状態に更新する
 * @returns 書いたコミットの数
 */
export async function writeMirrorCommits(
  dir: string,
  commits: readonly PlannedCommit[],
  tree: Map<string, string>,
): Promise<number> {
  const chunks: Buffer[] = [];
  let written = 0;
  let hasParent = await mirrorExists(dir);
  for (const commit of commits) {
    const changes = effectiveChanges(commit.changes, tree);
    if (changes.length === 0) continue;
    const seconds = Math.floor(Date.parse(commit.date) / 1000);
    if (Number.isNaN(seconds)) {
      throw new Error(`コミットの日時を読めません: ${commit.date}`);
    }
    chunks.push(
      Buffer.from(
        `commit ${MIRROR_REF}\nauthor ${commit.author.name} <${commit.author.email}> ${seconds} +0000\ncommitter ${COMMITTER} ${seconds} +0000\n`,
      ),
      dataCommand(commit.message),
    );
    if (written === 0 && hasParent) chunks.push(Buffer.from(`from ${MIRROR_REF}^0\n`));
    for (const change of changes) {
      if ("delete" in change) {
        chunks.push(Buffer.from(`D ${change.path}\n`));
      } else {
        chunks.push(Buffer.from(`M 100644 inline ${change.path}\n`), dataCommand(change.content));
      }
    }
    hasParent = true;
    written += 1;
  }
  if (written > 0) {
    await git(dir, ["fast-import", "--quiet", "--date-format=raw"], Buffer.concat(chunks));
  }
  return written;
}

export type FastForwardResult =
  | { status: "updated" | "up-to-date" }
  /**
   * git が何も書かずに止めた。reason が untracked のときは、取得する内容と同じ名前の未追跡のファイルがある。
   * それ以外は、ローカルで変更したファイルとサーバーの変更が重なっているか、競合を解消していないファイルがある
   */
  | { status: "blocked"; reason: "untracked" | "modified"; detail: string };

/** 作業中のブランチに同期先を取り込む。ローカルで変更したファイルは書き換えない */
export async function fastForwardToMirror(dir: string): Promise<FastForwardResult> {
  const before = await gitText(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]).catch((error) => {
    // コミットの無い（作成した直後の）ブランチ
    if (error instanceof GitError) return "";
    throw error;
  });
  const target = await gitText(dir, ["rev-parse", MIRROR_REF]);
  if (before === target) return { status: "up-to-date" };
  try {
    await git(dir, ["merge", "--ff-only", "--quiet", MIRROR_BRANCH]);
  } catch (error) {
    // ローカルの変更や未追跡のファイルと重なるとき、競合を解消していないファイルがあるとき
    if (error instanceof GitError && /would be overwritten|unmerged files/i.test(error.stderr)) {
      return {
        status: "blocked",
        reason: /untracked working tree files/.test(error.stderr) ? "untracked" : "modified",
        detail: error.stderr.trim(),
      };
    }
    throw error;
  }
  return { status: "updated" };
}

/** 作業中のブランチにあって同期先に無いコミットの数。同期先は CLI だけが進めるので、0 でなければユーザーのコミット */
export async function countLocalCommits(dir: string): Promise<number> {
  if (!(await gitSucceeds(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]))) return 0;
  return Number(await gitText(dir, ["rev-list", "--count", `${MIRROR_REF}..HEAD`]));
}

/** チェックアウトしているブランチ。ブランチの上にいなければ（detached HEAD）undefined */
export async function currentBranch(dir: string): Promise<string | undefined> {
  try {
    return await gitText(dir, ["symbolic-ref", "--short", "--quiet", "HEAD"]);
  } catch (error) {
    if (error instanceof GitError) return undefined;
    throw error;
  }
}

/** 同期先にあって作業中のブランチに取り込んでいないコミットの数 */
export async function countPendingCommits(dir: string): Promise<number> {
  if (!(await gitSucceeds(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]))) return 0;
  return Number(await gitText(dir, ["rev-list", "--count", `HEAD..${MIRROR_REF}`]));
}
