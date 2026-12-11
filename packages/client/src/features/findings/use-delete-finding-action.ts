import type { DeleteOptions } from "../../shared/api/query-client";
import type { RowAction } from "../../shared/components/row-actions-menu";
import { useConfirmDeleteAction } from "../../shared/hooks/use-confirm-delete-action";
import { useAuth } from "../auth/auth-context";
import { useDeleteFindingMutation } from "./use-findings";

/**
 * 「…」メニューに入れる Finding の削除。一覧の行の操作と詳細画面で共通。
 * 削除 API は管理者専用なので、管理者以外には null を返す
 *
 * @example
 * const deleteAction = useDeleteFindingAction(finding, () => navigate(domainPaths.findings(id)), { leavesPage: true });
 * <PageHeader menuItems={deleteAction ? [deleteAction] : undefined} />
 */
export function useDeleteFindingAction(
  finding: { id: number; title: string },
  onDeleted?: () => void,
  options?: DeleteOptions,
): RowAction | null {
  const { user } = useAuth();
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteFindingMutation(options);

  if (!user?.isAdmin) return null;

  return deleteAction({
    title: `Finding「${finding.title}」を削除してもよろしいですか？`,
    pending: deleteMutation.isPending,
    onConfirm: () => deleteMutation.mutate(finding.id, { onSuccess: () => onDeleted?.() }),
  });
}
