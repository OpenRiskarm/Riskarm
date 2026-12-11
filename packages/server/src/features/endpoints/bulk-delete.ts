import { endpoints } from "../../db/schema";
import { bulkSetDeletedHandler } from "../../shared/bulk-soft-delete";

/** エンドポイントの一括削除（管理者用、adminRequired の後に置く）。条件は単体の削除と同じ */
export const bulkDeleteEndpointsHandler = bulkSetDeletedHandler({
  table: endpoints,
  deleted: true,
});
