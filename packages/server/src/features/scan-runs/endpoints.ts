import { type SQL, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { scanRunEndpoints } from "../../db/schema";

type Db = AppEnv["Variables"]["db"];

/** 記録に紐付け済みかの判定。findUsableEndpoints の linked に渡す */
export function linkedToScanRun(scanRunId: number): SQL {
  return sql`EXISTS (SELECT 1 FROM scan_run_endpoints WHERE scan_run_endpoints.scan_run_id = ${scanRunId} AND scan_run_endpoints.endpoint_id = endpoints.id)`;
}

/**
 * 対象エンドポイントを入れる文。件数に関わらず JSON 1つをバインドする1文にする。
 *
 * @param scanRunId 作成時は直前の INSERT で作った行の id を引く SQL 式を渡す
 * @param condition 行を入れる条件（更新時の version 一致など）
 */
export function insertScanRunEndpoints(
  db: Db,
  scanRunId: number | SQL,
  endpointIds: readonly number[],
  condition?: SQL,
) {
  // drizzle は表の定義順にすべての列を並べるので、SELECT も同じ順にする
  return db.insert(scanRunEndpoints).select(sql`
    SELECT ${scanRunId}, value
    FROM json_each(${JSON.stringify(endpointIds)})
    ${condition ? sql`WHERE ${condition}` : sql``}
  `);
}
