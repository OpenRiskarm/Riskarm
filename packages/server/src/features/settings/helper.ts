import { DEFAULT_REPORT_HEADER } from "@riskarm/shared";
import { eq, getTableColumns } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { type Setting, settings } from "../../db/schema";

/**
 * 設定行が無いときに返す既定値。カラム定義の DEFAULT から導出し、スキーマと二重管理にしない。
 */
const columns = getTableColumns(settings);
const DEFAULT_SETTING: Setting = {
  id: 1,
  reportTitle: columns.reportTitle.default as string,
  notFoundPrefix: columns.notFoundPrefix.default as string,
  reportAuthor: columns.reportAuthor.default as string,
  sessionTtlDays: columns.sessionTtlDays.default as number,
  ...DEFAULT_REPORT_HEADER,
};

/**
 * 設定を読み出す。行が無ければ既定値を返し、書き込まない（報告書を表示するたびに D1 へ書き込ませない）。
 */
export async function readSettings(db: AppEnv["Variables"]["db"]): Promise<Setting> {
  const [setting] = await db.select().from(settings).where(eq(settings.id, 1));
  return setting ?? DEFAULT_SETTING;
}
