import type React from "react";
import {
  type BulkDeleteActionOptions,
  type BulkDeleteItem,
  useBulkDeleteAction,
} from "../hooks/use-bulk-delete-action";
import { ActionIcons } from "./action-icons";
import { BulkActionBar, bulkActionDisabledReason } from "./bulk-action-bar";
import { createBulkUndoToast } from "./bulk-undo-toast";
import { Button } from "./button";

/** 一覧の一括削除の結果と「元に戻す」を出すトースト。元に戻せるのは最新の一括削除だけ */
export const bulkDeleteToast = createBulkUndoToast("bulk-delete");

interface BulkDeleteBarProps extends Omit<BulkDeleteActionOptions, "toast"> {
  /** 選んだ行。name は削除の確認に出す */
  selected: readonly BulkDeleteItem[];
  /** 行を選んでいない間に示す一覧の件数 */
  total: number | undefined;
  loading: boolean;
  /** 削除を送っている間は押せなくする */
  pending: boolean;
  onClear: () => void;
}

/**
 * 表のツールバーに置く、選んだ行の一括削除。行を選んでいない間は一覧の件数を示し、削除を押せなくする
 *
 * @example
 * <BulkDeleteBar noun="遷移フロー" selected={flows.map((f) => ({ id: f.id, name: f.name }))} total={total} loading={false} pending={bulkDelete.isPending}
 *   remove={bulkDelete.mutateAsync} restore={undo.mutate} onClear={clearSelection} onApplied={clearSelectionIfUnchanged} />
 */
export const BulkDeleteBar: React.FC<BulkDeleteBarProps> = ({
  selected,
  total,
  loading,
  pending,
  onClear,
  ...options
}) => {
  const remove = useBulkDeleteAction({ ...options, toast: bulkDeleteToast });
  return (
    <BulkActionBar
      label={`選択した${options.noun}の一括操作`}
      selectedCount={selected.length}
      total={total}
      loading={loading}
      onClear={onClear}
    >
      <Button
        size="sm"
        variant="secondary"
        icon={ActionIcons.delete}
        disabledReason={bulkActionDisabledReason(selected.length, pending)}
        onClick={() => void remove(selected)}
      >
        削除
      </Button>
    </BulkActionBar>
  );
};
