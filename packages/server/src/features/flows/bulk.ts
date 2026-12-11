import { flows } from "../../db/schema";
import { bulkSetDeletedHandler } from "../../shared/bulk-soft-delete";
import { activeDomainExists } from "../domains/query";

// 単体と同じく、削除済みのドメインの遷移フローは変えない
const condition = () => activeDomainExists(flows.domainId);

/** 遷移フローの一括削除（管理者用、adminRequired の後に置く） */
export const bulkDeleteFlowsHandler = bulkSetDeletedHandler({
  table: flows,
  deleted: true,
  condition,
});

/** 遷移フローの一括復元（管理者用、adminRequired の後に置く） */
export const bulkRestoreFlowsHandler = bulkSetDeletedHandler({
  table: flows,
  deleted: false,
  condition,
});
