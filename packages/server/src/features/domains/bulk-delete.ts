import { domains } from "../../db/schema";
import { bulkSetDeletedHandler } from "../../shared/bulk-soft-delete";

const options = { table: domains, revision: "domain" } as const;

/** ドメインの一括削除（管理者用、adminRequired の後に置く）。単体と同じく更新履歴に残す */
export const bulkDeleteDomainsHandler = bulkSetDeletedHandler({
  ...options,
  deleted: true,
  event: (actor, count) => ({ kind: "domain.bulkDeleted", actor, count }),
});

/** ドメインの一括復元（管理者用、adminRequired の後に置く） */
export const bulkRestoreDomainsHandler = bulkSetDeletedHandler({
  ...options,
  deleted: false,
  event: (actor, count) => ({ kind: "domain.bulkRestored", actor, count }),
});
