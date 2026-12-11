import { z } from "zod";
import { uniqueIds } from "./fields";
import { pageSizeOptions } from "./list";

/** 一括操作で一度に指定できる行の数。一覧の 1 ページの最大件数と同じ（選択はページごと） */
export const MAX_BULK_ITEMS = Math.max(...pageSizeOptions);

/** 一括の削除と復元。バージョンは受け取らず、変えた行のバージョンを 1 増やす */
export const bulkIdsSchema = z.object({ ids: uniqueIds("ids", MAX_BULK_ITEMS) });
export type BulkIdsInput = z.input<typeof bulkIdsSchema>;

/** 削除した行の id。存在しない行・対象外の行・権限の無い行は含めない。id の昇順 */
export type BulkDeleteResponse = { deletedIds: number[] };
/** 復元した行の id。BulkDeleteResponse と同じ規則 */
export type BulkRestoreResponse = { restoredIds: number[] };
