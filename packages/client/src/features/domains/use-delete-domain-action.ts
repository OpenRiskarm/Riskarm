import type { RowAction } from "../../shared/components/row-actions-menu";
import { useConfirmDeleteAction } from "../../shared/hooks/use-confirm-delete-action";
import { useAuth } from "../auth/auth-context";
import { useDeleteDomainMutation } from "./use-domains";

/**
 * 「…」メニューに入れるドメインの削除。削除 API は管理者専用なので、管理者以外には null を返す
 *
 * @example
 * const deleteAction = useDeleteDomainAction(domain, () => navigate("/domains"));
 * <PageHeader menuItems={deleteAction ? [deleteAction] : undefined} />
 */
export function useDeleteDomainAction(
  domain: { id: number; name: string },
  onDeleted?: () => void,
): RowAction | null {
  const { user } = useAuth();
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteDomainMutation();

  if (!user?.isAdmin) return null;

  return deleteAction({
    title: `ドメイン「${domain.name}」を削除してもよろしいですか？`,
    pending: deleteMutation.isPending,
    onConfirm: () => deleteMutation.mutate(domain.id, { onSuccess: () => onDeleted?.() }),
  });
}
