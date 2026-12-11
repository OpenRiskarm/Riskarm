import { findingTemplates } from "../../db/schema";
import { bulkSetDeletedHandler } from "../../shared/bulk-soft-delete";

const options = { table: findingTemplates, revision: "template" } as const;

/** テンプレートの一括削除（管理者用、adminRequired の後に置く）。単体と同じく更新履歴に残す */
export const bulkDeleteTemplatesHandler = bulkSetDeletedHandler({
  ...options,
  deleted: true,
  event: (actor, count) => ({ kind: "template.bulkDeleted", actor, count }),
});

/** テンプレートの一括復元（管理者用、adminRequired の後に置く） */
export const bulkRestoreTemplatesHandler = bulkSetDeletedHandler({
  ...options,
  deleted: false,
  event: (actor, count) => ({ kind: "template.bulkRestored", actor, count }),
});
