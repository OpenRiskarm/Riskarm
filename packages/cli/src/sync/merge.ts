import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  blobId,
  type FastForwardResult,
  fastForwardToMirror,
  GitError,
  git,
  MIRROR_BRANCH,
  readBlobs,
  readMirrorTree,
  readTree,
} from "./git";
import { type Kind, kinds, matchRecordPath, parseRecord, renderRecord } from "./kinds";
import {
  changedPaths,
  deletedGuidance,
  hasConflictMarkers,
  isInternalPath,
  readWorkingFile,
} from "./push";

/** 取り込みの間、編集を退避する git stash の名前。中断したときに、次の実行で見つける */
const STASH_MESSAGE = "riskarm: Riskarm の変更を取り込む前の編集";
/**
 * 送信しないファイルを Riskarm の内容にしたときに、手元の内容（取り込みの退避）を残す ref。
 * git stash の一覧に残すと、ユーザーの git stash pop で適用されるので、一覧の外に置く
 */
const KEPT_REF = "refs/riskarm/kept";
/** ユーザー名を設定していない環境でも git stash を使えるようにする */
const IDENTITY = ["-c", "user.name=Riskarm", "-c", "user.email=riskarm@riskarm.invalid"];

/** Riskarm の変更を重ねた、編集中のファイル */
export interface MergedFile {
  path: string;
  message: string;
  /**
   * 送信の前に内容を確かめる（両方が同じ項目を変えた、読めない、ロールの並び順が Riskarm で変わった、
   * どちらかで削除した）。push はこの実行で送らない
   */
  held: boolean;
}

/** ロールの並び順が Riskarm で変わったこと */
const ROLES_REORDERED_FACT = "同じドメインのロールの並び順が Riskarm で変わりました。";
/** 並び順が変わった後に、手元の sortOrder で確かめること */
const SORT_ORDER_CHECK =
  "ほかのロールのファイルの sortOrder を見て、このファイルの sortOrder が意図した位置を指しているかを確かめ";
/** ロールの並び順が Riskarm で変わったときの表示 */
export const ROLES_REORDERED = `${ROLES_REORDERED_FACT}${SORT_ORDER_CHECK}てから riskarm push を実行します`;
/** 競合の印を解消する手順 */
const RESOLVE_MARKERS = "、競合の印（<<<<<<<）を解消して";

export type MergeResult = (
  | { status: "merged"; ff: FastForwardResult; merged: MergedFile[] }
  /** 競合の印を解消していないファイルに、サーバーの変更が重なっている。何も変えていない */
  | { status: "markers"; paths: string[] }
) & {
  /**
   * 手元で sortOrder を変えたロールのファイルのうち、Riskarm では変わっていないが、
   * 同じドメインのロールの並び順が Riskarm で変わったもの。ファイルは書き換えない
   */
  reordered: string[];
};

/** 変わったパス。削除と作成を名前の変更とみなすと、元のパスが出ないので、名前の変更を判定しない */
const nameList = async (dir: string, args: string[]) =>
  new Set(
    (await git(dir, [...args, "--no-renames", "--name-only", "-z"]))
      .toString()
      .split("\0")
      .filter(Boolean),
  );

async function hasHead(dir: string): Promise<boolean> {
  try {
    await git(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    return true;
  } catch (error) {
    if (error instanceof GitError) return false;
    throw error;
  }
}

type ParsedRecord = ReturnType<typeof parseRecord>;

/** before から after で、値が変わった項目（行を消した項目を含む） */
const changedFields = (before: ParsedRecord, after: ParsedRecord) =>
  Object.keys({ ...before.fields, ...after.fields }).filter(
    (key) => !isDeepStrictEqual(before.fields[key], after.fields[key]),
  );

/**
 * 項目ごとに重ねる。Riskarm の内容に、手元で変えた項目を重ねる。id、version、編集できない項目は Riskarm の値。
 * どれかが読めなければ、読めない理由（reason）を返す
 *
 * @returns overlap は、両方が別の値に変えた項目。空のときだけ text を使う。
 *   ours と base は、version と編集できない項目を Riskarm の値にして、取得した書式で書き直した内容
 */
function mergeFields(kind: Kind | undefined, ours: string, base: string, theirs: string) {
  if (!kind) return { reason: "同期する種類のファイルではありません" };
  let records: ParsedRecord[];
  try {
    records = [ours, base, theirs].map((text) => parseRecord(kind, text));
  } catch (error) {
    return { reason: (error as Error).message };
  }
  const [local, original, remote] = records as [ParsedRecord, ParsedRecord, ParsedRecord];
  const localChanged = changedFields(original, local);
  const remoteChanged = changedFields(original, remote);
  const overlap = localChanged.filter(
    (key) =>
      remoteChanged.includes(key) && !isDeepStrictEqual(local.fields[key], remote.fields[key]),
  );
  const fields = { ...remote.fields };
  for (const key of localChanged) {
    // 行を消した項目は消したまま残し、送信の検証で示す
    if (key in local.fields) fields[key] = local.fields[key];
    else delete fields[key];
  }
  const render = (values: Record<string, unknown>) =>
    renderRecord(kind, {
      id: remote.id,
      version: remote.version,
      fields: values,
      readOnly: remote.readOnly,
    });
  return {
    text: render(fields),
    ours: render(local.fields),
    base: render(original.fields),
    overlap,
    remoteChanged,
  };
}

const roleKind = kinds.find((kind) => kind.name === "role") as Kind;

/**
 * ドメインのロールの並び順が Riskarm で変わったか（ロールの作成と削除を含む）。
 * ロールの sortOrder は並びの中の位置なので、並びが変わった後に手元の値を送ると、意図と違う位置に移る
 */
async function rolesReordered(
  dir: string,
  domainId: number | undefined,
  remote: ReadonlySet<string>,
  headTree: Map<string, string>,
  mirrorTree: Map<string, string>,
): Promise<boolean> {
  const paths = [...remote].filter((path) => {
    const match = matchRecordPath(path);
    return match?.kind === roleKind && match.domainId === domainId;
  });
  const blobs = await readBlobs(dir, [
    ...new Set(
      paths.flatMap((path) =>
        [headTree.get(path), mirrorTree.get(path)].filter((id) => id !== undefined),
      ),
    ),
  ]);
  const sortOrder = (blob: string | undefined) =>
    blob === undefined
      ? undefined
      : parseRecord(roleKind, blobs.get(blob) as string).fields.sortOrder;
  return paths.some((path) => sortOrder(headTree.get(path)) !== sortOrder(mirrorTree.get(path)));
}

/**
 * 手元で sortOrder を変えたロールのファイルのうち、同じドメインのロールの並び順が Riskarm で変わったもの
 */
async function findReorderedRoles(
  dir: string,
  local: readonly string[],
  remote: ReadonlySet<string>,
  headTree: Map<string, string>,
  mirrorTree: Map<string, string>,
): Promise<string[]> {
  const roles = local.filter((path) => matchRecordPath(path)?.kind === roleKind);
  const blobs = await readBlobs(dir, [
    ...new Set(roles.flatMap((path) => headTree.get(path) ?? [])),
  ]);
  const reorderedDomains = new Map<number | undefined, Promise<boolean>>();
  const result: string[] = [];
  for (const path of roles) {
    const ours = await readWorkingFile(dir, path);
    // 削除は、ほかのロールの位置を変えない
    if (ours === undefined) continue;
    const base = headTree.get(path);
    let changed: boolean;
    try {
      changed =
        parseRecord(roleKind, ours).fields.sortOrder !==
        (base === undefined
          ? undefined
          : parseRecord(roleKind, blobs.get(base) as string).fields.sortOrder);
    } catch {
      // 読めないファイルは、取り込みと送信の検証で理由を示し、送信しない
      continue;
    }
    if (!changed) continue;
    const domainId = matchRecordPath(path)?.domainId;
    if (!reorderedDomains.has(domainId)) {
      reorderedDomains.set(domainId, rolesReordered(dir, domainId, remote, headTree, mirrorTree));
    }
    if (await reorderedDomains.get(domainId)) result.push(path);
  }
  return result;
}

/**
 * 手元で sortOrder を変えたロールのファイルのうち、Riskarm では変わっていないが、
 * 同じドメインのロールの並び順が Riskarm で変わったもの
 */
export async function reorderedRoles(dir: string): Promise<string[]> {
  if (!(await hasHead(dir))) return [];
  const { local, remote } = await localAndRemoteChanges(dir);
  const [headTree, mirrorTree] = await Promise.all([readTree(dir, "HEAD"), readMirrorTree(dir)]);
  const paths = await findReorderedRoles(dir, local, remote, headTree, mirrorTree);
  return paths.filter((path) => !remote.has(path));
}

/** 手元で変えたファイル（未追跡を含む）と、取り込んでいない Riskarm の変更 */
async function localAndRemoteChanges(dir: string) {
  const [local, remote] = await Promise.all([
    changedPaths(dir),
    hasHead(dir).then(async (exists) =>
      exists
        ? nameList(dir, ["diff", "HEAD", MIRROR_BRANCH])
        : new Set((await readMirrorTree(dir)).keys()),
    ),
  ]);
  return { local, remote };
}

/**
 * 手元で変えたファイルのうち、取り込んでいない Riskarm の変更と重なるもの。
 * sortOrder を変えたロールのファイルは、同じドメインのロールの並び順が Riskarm で変わっていれば重なる
 *
 * @param newOnly 作業中のブランチに無いファイル（未追跡のファイルと、git add した新規のファイル）に限る。
 *   mergeMirror は、それ以外の重なったファイルを退避して取り込むので、取り込みを止める原因はこれだけになる
 */
export async function overlappingPaths(dir: string, newOnly = false): Promise<string[]> {
  const { local, remote } = await localAndRemoteChanges(dir);
  const [headTree, mirrorTree] = await Promise.all([readTree(dir, "HEAD"), readMirrorTree(dir)]);
  const overlaps = local.filter((path) => remote.has(path) && !(newOnly && headTree.has(path)));
  if (newOnly) return overlaps;
  const reordered = (await hasHead(dir))
    ? await findReorderedRoles(dir, local, remote, headTree, mirrorTree)
    : [];
  return [...new Set([...overlaps, ...reordered])];
}

/** 3 つの内容を行ごとに重ねる。両方が変えた行には競合の印を残す */
async function mergeText(dir: string, ours: string, base: string, theirs: string) {
  const work = join(dir, ".git", "riskarm-merge");
  await mkdir(work, { recursive: true });
  const [oursPath, basePath, theirsPath] = ["ours", "base", "theirs"].map((name) =>
    join(work, name),
  ) as [string, string, string];
  await Promise.all([
    writeFile(oursPath, ours),
    writeFile(basePath, base),
    writeFile(theirsPath, theirs),
  ]);
  let conflicts = false;
  try {
    await git(dir, [
      "merge-file",
      "-L",
      "手元の編集",
      "-L",
      "取得したときの内容",
      "-L",
      "Riskarm",
      oursPath,
      basePath,
      theirsPath,
    ]);
  } catch (error) {
    // 終了コードは競合の数。負の値（git の失敗）は 255 などになる
    const code = error instanceof GitError ? Number(error.exitCode) : Number.NaN;
    if (!(code > 0 && code < 128)) throw error;
    conflicts = true;
  }
  const merged = await readFile(oursPath, "utf8");
  await rm(work, { recursive: true, force: true });
  return { merged, conflicts };
}

/**
 * 前回の取り込みが中断して、退避した編集が git stash に残っているか
 */
export async function hasLeftoverStash(dir: string): Promise<boolean> {
  const list = (await git(dir, ["stash", "list", "--format=%s"])).toString();
  return list.split("\n").some((line) => line.endsWith(STASH_MESSAGE));
}

/**
 * 同期先（riskarm ブランチ）を作業中のブランチに取り込む。サーバーの変更と編集中のファイルが重なるときは、
 * ファイルごとに編集へ重ねる（両方で変更）、編集を残す（Riskarm で削除）、Riskarm の内容に戻す（手元で削除）。
 * 中断しても編集が失われないよう、重なったファイルを git stash に退避してから書き、書き終えてから退避を削除する。
 * ロックを取った後に呼ぶ
 *
 * @param pushing push の中の取り込み。重ねたファイルを、その実行で送ることがある
 */
export async function mergeMirror(dir: string, pushing = false): Promise<MergeResult> {
  if (!(await hasHead(dir)))
    return { status: "merged", ff: await fastForwardToMirror(dir), merged: [], reordered: [] };
  const { local, remote } = await localAndRemoteChanges(dir);
  const [headTree, mirrorTree] = await Promise.all([readTree(dir, "HEAD"), readMirrorTree(dir)]);
  const reorderedPaths = new Set(
    await findReorderedRoles(dir, local, remote, headTree, mirrorTree),
  );
  // Riskarm でも変わったファイルは、下で重ねるときに示す
  const reordered = [...reorderedPaths].filter((path) => !remote.has(path));
  const overlaps: { path: string; ours?: string; base: string; theirs?: string; same: boolean }[] =
    [];
  for (const path of local) {
    if (!remote.has(path)) continue;
    const baseBlob = headTree.get(path);
    // 作業中のブランチに無いファイルは、未追跡のファイルと同じく git が理由を示す
    if (!baseBlob) continue;
    const ours = await readWorkingFile(dir, path);
    const theirsBlob = mirrorTree.get(path);
    // 手元の内容が Riskarm と同じ（送信済みなど）でも、git merge --ff-only が失敗するので、退避して Riskarm の内容にする
    const same =
      ours === undefined
        ? theirsBlob === undefined
        : theirsBlob !== undefined && blobId(ours) === theirsBlob;
    overlaps.push({ path, ours, base: baseBlob, theirs: theirsBlob, same });
  }
  if (overlaps.length === 0)
    return { status: "merged", ff: await fastForwardToMirror(dir), merged: [], reordered };

  const markers = overlaps.filter(({ ours }) => ours !== undefined && hasConflictMarkers(ours));
  if (markers.length > 0)
    return { status: "markers", paths: markers.map(({ path }) => path), reordered };

  const blobs = await readBlobs(dir, [
    ...new Set(overlaps.flatMap(({ base, theirs }) => (theirs ? [base, theirs] : [base]))),
  ]);
  const paths = overlaps.map(({ path }) => path);
  // パスの * や [ を、ほかのファイルに一致させない
  await git(dir, [
    ...IDENTITY,
    "--literal-pathspecs",
    "stash",
    "push",
    "--quiet",
    "-m",
    STASH_MESSAGE,
    "--",
    ...paths,
  ]);
  /** Riskarm の内容にした送信しないファイルがある。手元の内容は KEPT_REF に残す */
  let replacedInternal = false;
  const ff = await fastForwardToMirror(dir);
  if (ff.status === "blocked") {
    // 重なっていないファイルが理由で止まった。退避した編集を戻して、git の理由を示す
    await git(dir, [...IDENTITY, "stash", "pop", "--quiet"]);
    return { status: "merged", ff, merged: [], reordered };
  }

  const merged: MergedFile[] = [];
  for (const { path, ours, base, theirs, same } of overlaps) {
    if (same) continue;
    const match = matchRecordPath(path);
    const kind = match?.kind;
    const baseText = blobs.get(base) as string;
    // 取得で作るファイル（AGENTS.md など）。push で送信しないので、送信を案内しない
    const internal = isInternalPath(path);
    if (ours === undefined) {
      merged.push({
        path,
        held: !internal,
        message: `手元で削除したファイルが Riskarm で変更されたので、削除を取り消しました。${internal ? "このファイルは送信しません" : `削除するときは、内容を確かめてから再び削除して、同期先の最上位で riskarm push --delete ${path} を実行します`}`,
      });
      continue;
    }
    if (theirs === undefined) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), ours);
      merged.push({
        path,
        held: true,
        message: `Riskarm で削除されています。編集はファイルに残しました。${deletedGuidance(kind)}`,
      });
      continue;
    }
    const theirsText = blobs.get(theirs) as string;
    if (internal) {
      // 競合の印を残すと、印の検査で次の取り込みと push が止まる。送信しないので Riskarm の内容を優先する
      const result = await mergeText(dir, ours, baseText, theirsText);
      if (result.conflicts) {
        replacedInternal = true;
        merged.push({
          path,
          held: false,
          message: `手元と Riskarm で同じ行を変えたので、Riskarm の内容にしました。このファイルは送信しません。手元の内容は git show ${KEPT_REF}:${path} で確かめられます`,
        });
        continue;
      }
      await writeFile(join(dir, path), result.merged);
      merged.push({
        path,
        held: false,
        message: `Riskarm でも変更されたので、Riskarm の変更を編集に行ごとに重ねました。このファイルは送信しません。手元の編集が不要なら、同期先の最上位で git restore ${path} を実行して Riskarm の内容に戻します`,
      });
      continue;
    }
    const fields = mergeFields(kind, ours, baseText, theirsText);
    if ("reason" in fields) {
      // 読めないファイルは、行ごとに重ねて、ユーザーに確かめてもらう
      const result = await mergeText(dir, ours, baseText, theirsText);
      await writeFile(join(dir, path), result.merged);
      merged.push({
        path,
        held: true,
        message: `項目として読めないので、Riskarm の変更を編集に行ごとに重ねました。読めない理由: ${fields.reason}。内容を確かめて${result.conflicts ? RESOLVE_MARKERS : ""}から riskarm push を実行します`,
      });
      continue;
    }
    // 送信済みの変更や書式だけの変更など、重ねた結果が Riskarm と同じなら、Riskarm の内容のまま（fast-forward で書き換え済み）
    if (fields.text === theirsText) continue;
    const changedInRiskarm =
      fields.remoteChanged.length > 0
        ? `Riskarm で変わった項目: ${fields.remoteChanged.join("、")}。`
        : "";
    // Riskarm でもこのロールの sortOrder が別の値に変わったときは、両方で変えた項目として示す
    const reorderedHere = reorderedPaths.has(path) && !fields.overlap.includes("sortOrder");
    if (fields.overlap.length === 0) {
      await writeFile(join(dir, path), fields.text);
      merged.push({
        path,
        held: reorderedHere,
        message: `Riskarm でも変更されたので、手元で変えた項目を Riskarm の内容に重ねました。${changedInRiskarm}${reorderedHere ? ROLES_REORDERED : pushing ? "送信していなければ riskarm push で送信します" : "riskarm push で送信します"}`,
      });
      continue;
    }
    // 両方が同じ項目を変えたファイルは、行ごとに重ねて、ユーザーに確かめてもらう（書式の違いで偽の競合にしない）
    const result = await mergeText(dir, fields.ours, fields.base, theirsText);
    await writeFile(join(dir, path), result.merged);
    merged.push({
      path,
      held: true,
      message: [
        `Riskarm でも変更されたので、編集に行ごとに重ねました。${changedInRiskarm}`,
        `両方で変えた項目: ${fields.overlap.join("、")}。`,
        reorderedHere
          ? `${ROLES_REORDERED_FACT}${SORT_ORDER_CHECK}ます。両方で変えた項目の値も`
          : "値を",
        `確かめて${result.conflicts ? RESOLVE_MARKERS : ""}から riskarm push を実行します`,
      ].join(""),
    });
  }
  // 退避を削除する前に残し、途中で止まっても手元の内容を失わない。前の内容は reflog に残る
  if (replacedInternal) {
    await git(dir, [...IDENTITY, "update-ref", "--create-reflog", KEPT_REF, "refs/stash"]);
  }
  await git(dir, ["stash", "drop", "--quiet"]);
  return { status: "merged", ff, merged, reordered };
}
