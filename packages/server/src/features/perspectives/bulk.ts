import { perspectives } from "../../db/schema";
import { bulkSetDeletedHandler } from "../../shared/bulk-soft-delete";
import { visibleTo } from "./query";

/** 診断観点の一括削除（管理者用、adminRequired の後に置く）。条件は単体の削除と同じ */
export const bulkDeletePerspectivesHandler = bulkSetDeletedHandler({
  table: perspectives,
  deleted: true,
});

/** 診断観点の一括復元（管理者用、adminRequired の後に置く）。条件は単体の復元と同じ */
export const bulkRestorePerspectivesHandler = bulkSetDeletedHandler({
  table: perspectives,
  deleted: false,
  condition: visibleTo,
});
