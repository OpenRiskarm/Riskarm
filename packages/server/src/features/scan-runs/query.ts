import { endpointOptionLabel, type ScanRunResponse } from "@riskarm/shared";
import { asc, desc, eq, type SQL, sql } from "drizzle-orm";
import type { AppEnv, SafeUser } from "../../app";
import {
  domains,
  endpoints,
  scanRunEndpoints,
  scanRunFiles,
  scanRuns,
  users,
} from "../../db/schema";

type Db = AppEnv["Variables"]["db"];

/** endpointId に紐付く記録だけにする条件。endpoint_id の索引から記録を引けるよう IN で書く */
export function linkedToEndpoint(endpointId: number): SQL {
  return sql`${scanRuns.id} IN (SELECT ${scanRunEndpoints.scanRunId} FROM ${scanRunEndpoints} WHERE ${scanRunEndpoints.endpointId} = ${endpointId})`;
}

/**
 * 条件に合う記録を、対象エンドポイントとファイルを含めて実行日時の新しい順に返す。
 * `where` には scan_runs の列を使える。
 * 3つの SELECT は batch にせず並行して送る。D1 の batch は結果を列名で読むので、
 * JOIN した表の同名の列（scan_runs.id と users.id など）が上書きされて取り違える。
 *
 * @example
 * await loadScanRuns(db, eq(scanRuns.domainId, domainId));
 */
export async function loadScanRuns(db: Db, where: SQL | undefined): Promise<ScanRunResponse[]> {
  const [runRows, endpointRows, fileRows] = await Promise.all([
    db
      .select({
        run: scanRuns,
        domainUrl: domains.url,
        createdBy: { id: users.id, username: users.username },
      })
      .from(scanRuns)
      .innerJoin(domains, eq(domains.id, scanRuns.domainId))
      .leftJoin(users, eq(users.id, scanRuns.createdByUserId))
      .where(where)
      .orderBy(desc(scanRuns.executedAt), desc(scanRuns.id)),
    db
      .select({
        scanRunId: scanRunEndpoints.scanRunId,
        id: endpoints.id,
        method: endpoints.method,
        origin: endpoints.origin,
        path: endpoints.path,
        deleted: endpoints.deleted,
      })
      .from(scanRunEndpoints)
      .innerJoin(scanRuns, eq(scanRuns.id, scanRunEndpoints.scanRunId))
      .innerJoin(endpoints, eq(endpoints.id, scanRunEndpoints.endpointId))
      .where(where)
      .orderBy(asc(scanRunEndpoints.endpointId)),
    db
      .select({
        scanRunId: scanRunFiles.scanRunId,
        id: scanRunFiles.id,
        filename: scanRunFiles.filename,
        size: scanRunFiles.size,
        contentType: scanRunFiles.contentType,
        uploadedByUserId: scanRunFiles.uploadedByUserId,
        createdAt: scanRunFiles.createdAt,
      })
      .from(scanRunFiles)
      .innerJoin(scanRuns, eq(scanRuns.id, scanRunFiles.scanRunId))
      .where(where)
      .orderBy(asc(scanRunFiles.id)),
  ]);

  const byId = new Map<number, ScanRunResponse & { domainUrl: string | null }>();
  for (const { run, domainUrl, createdBy } of runRows) {
    const { createdByUserId: _, ...rest } = run;
    byId.set(run.id, {
      ...rest,
      createdBy: createdBy?.id ? createdBy : null,
      endpoints: [],
      files: [],
      domainUrl,
    });
  }
  for (const { scanRunId, id, deleted, ...endpoint } of endpointRows) {
    const item = byId.get(scanRunId);
    item?.endpoints.push({ id, label: endpointOptionLabel(endpoint, item.domainUrl), deleted });
  }
  for (const { scanRunId, ...file } of fileRows) {
    byId.get(scanRunId)?.files.push(file);
  }
  return [...byId.values()].map(({ domainUrl: _, ...run }) => run);
}

export async function loadScanRun(db: Db, id: number): Promise<ScanRunResponse | undefined> {
  const [run] = await loadScanRuns(db, eq(scanRuns.id, id));
  return run;
}

/** 操作できる記録。削除済みのドメインの記録は管理者だけが操作できる（findings と同じ） */
export async function findAccessibleScanRun(db: Db, id: number, user: SafeUser | undefined) {
  const [row] = await db
    .select({
      id: scanRuns.id,
      domainId: scanRuns.domainId,
      createdByUserId: scanRuns.createdByUserId,
      domainDeleted: domains.deleted,
    })
    .from(scanRuns)
    .innerJoin(domains, eq(domains.id, scanRuns.domainId))
    .where(eq(scanRuns.id, id));
  return row && (!row.domainDeleted || user?.isAdmin) ? row : undefined;
}

/** 記録を削除できるのは、記録の作成者と管理者。ファイルはこれに加えて添付した人も削除できる */
export function canDelete(
  run: { createdByUserId: number | null },
  user: SafeUser | undefined,
): boolean {
  return Boolean(user?.isAdmin) || (user !== undefined && run.createdByUserId === user.id);
}

/**
 * 行を削除した後に R2 のオブジェクトを削除する。失敗しても行は戻さず、残ったキーを記録する。
 * 一括削除でも Workers の subrequest を 1 回にするよう、1 回の要求でまとめて削除する
 */
export async function deleteStoredFiles(
  storage: AppEnv["Variables"]["storage"],
  keys: readonly string[],
): Promise<void> {
  if (!storage) {
    console.error("[scan-runs] ストレージを利用できないため、ファイルを削除していません:", {
      keys,
    });
    return;
  }
  for (let start = 0; start < keys.length; start += R2_DELETE_LIMIT) {
    const chunk = keys.slice(start, start + R2_DELETE_LIMIT);
    await storage.delete(chunk).catch((error: unknown) => {
      console.error("[scan-runs] ファイルの削除に失敗しました:", { keys: chunk }, error);
    });
  }
}

/** R2 の 1 回の削除で指定できるキーの数 */
const R2_DELETE_LIMIT = 1000;
