/** レポート画面へ確定したページ番号を渡すイベント。 */
export const REPORT_PAGINATION_EVENT = "riskarm:report-pagination";
/** サーバー側の印刷処理を変更したときも保存済みPDFを再生成する。 */
export const REPORT_RENDER_VERSION = 7;
export type ReportPageMap = Record<string, number>;
