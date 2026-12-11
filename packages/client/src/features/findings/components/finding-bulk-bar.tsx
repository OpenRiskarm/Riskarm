import type { FindingListItem } from "@riskarm/shared";
import { ChevronDown } from "lucide-react";
import type React from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import {
  BulkActionBar,
  bulkActionDisabledReason,
} from "../../../shared/components/bulk-action-bar";
import { Button } from "../../../shared/components/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../../shared/components/menu";
import { ToolbarDivider } from "../../../shared/components/table";
import { useBulkDeleteAction } from "../../../shared/hooks/use-bulk-delete-action";
import { useAuth } from "../../auth/auth-context";
import {
  type BulkAssignmentRole,
  bulkAssignmentUndoRequests,
  findingBulkToast,
  useBulkAssignmentMutation,
  useBulkDeleteFindingsMutation,
  useBulkRestoreFindingsMutation,
  useUndoBulkAssignmentMutation,
} from "../use-findings";

const ROLE_LABELS: Record<BulkAssignmentRole, string> = {
  assignee: "担当者",
  reviewer: "レビュアー",
};

interface FindingBulkBarProps {
  selectedItems: FindingListItem[];
  /** 行を選んでいない間に示す一覧の件数 */
  total: number | undefined;
  loading: boolean;
  users: readonly { id: number; label: string }[];
  onClear: () => void;
  /** 操作が終わったとき。ボタンを押した時点の描画で渡された関数を呼ぶ */
  onApplied: () => void;
}

/**
 * 選んだ Finding をまとめて削除するか、担当者・レビュアーをまとめて変える。削除と担当者は管理者だけが行える。
 * 変えた後は、変更前へ戻す操作をトーストに添える
 */
export const FindingBulkBar: React.FC<FindingBulkBarProps> = ({
  selectedItems,
  total,
  loading,
  users,
  onClear,
  onApplied,
}) => {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const bulkDelete = useBulkDeleteFindingsMutation();
  const restore = useBulkRestoreFindingsMutation("undo");
  const assignAssignee = useBulkAssignmentMutation("assignee");
  const assignReviewer = useBulkAssignmentMutation("reviewer");
  const undoAssignee = useUndoBulkAssignmentMutation("assignee");
  const undoReviewer = useUndoBulkAssignmentMutation("reviewer");
  const busy = [bulkDelete, assignAssignee, assignReviewer].some((m) => m.isPending);
  const disabledReason = bulkActionDisabledReason(selectedItems.length, busy);

  const remove = useBulkDeleteAction({
    noun: "Finding",
    remove: bulkDelete.mutateAsync,
    restore: restore.mutate,
    toast: findingBulkToast,
    onApplied,
  });

  const assign = async (role: BulkAssignmentRole, userId: number | null, label: string) => {
    const findingIds = selectedItems.map((item) => item.id);
    const mutation = role === "assignee" ? assignAssignee : assignReviewer;
    const undo = role === "assignee" ? undoAssignee : undoReviewer;
    const showResult = findingBulkToast.begin();
    let changes: { id: number; previous: number | null }[];
    try {
      ({ changes } = await mutation.mutateAsync({ findingIds, userId }));
    } catch {
      return;
    }
    onApplied();
    const change = `の${ROLE_LABELS[role]}を「${label}」にしました`;
    const requests = bulkAssignmentUndoRequests(changes);
    showResult(
      changes.length === findingIds.length
        ? `${changes.length}件${change}`
        : `${findingIds.length}件中${changes.length}件${change}。残りはすでに「${label}」だったか、ほかのユーザーが削除・変更しました`,
      {
        undo: requests.length > 0 ? () => undo.mutate(requests) : undefined,
        changed: { field: role, ids: changes.map((c) => c.id) },
      },
    );
  };

  const assignmentMenu = (role: BulkAssignmentRole) => {
    // 管理者以外は自分が担当者の行だけを選べるので、自分をレビュアーにはできない
    const choices =
      role === "reviewer" && !isAdmin ? users.filter((u) => u.id !== user?.id) : users;
    return (
      <Menu>
        <MenuTrigger asChild>
          <Button size="sm" variant="secondary" disabledReason={disabledReason}>
            {ROLE_LABELS[role]}を変更
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          </Button>
        </MenuTrigger>
        <MenuContent align="start">
          <MenuItem onSelect={() => void assign(role, null, "未割当")}>未割当</MenuItem>
          {choices.map((choice) => (
            <MenuItem key={choice.id} onSelect={() => void assign(role, choice.id, choice.label)}>
              {choice.label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    );
  };

  return (
    <BulkActionBar
      label="選択したFindingの一括操作"
      selectedCount={selectedItems.length}
      total={total}
      loading={loading}
      onClear={onClear}
    >
      {isAdmin && assignmentMenu("assignee")}
      {assignmentMenu("reviewer")}
      {isAdmin && (
        <>
          <ToolbarDivider />
          <Button
            size="sm"
            variant="secondary"
            icon={ActionIcons.delete}
            disabledReason={disabledReason}
            onClick={() => void remove(selectedItems.map(({ id, title }) => ({ id, name: title })))}
          >
            削除
          </Button>
        </>
      )}
    </BulkActionBar>
  );
};
