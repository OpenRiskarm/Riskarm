import type React from "react";
import { ActionIcons } from "./action-icons";
import { Button } from "./button";
import { Skeleton } from "./skeleton";
import { ToolbarDivider } from "./table";

/** 行を選んでいない間の、一括操作を押せない理由 */
export const NO_SELECTION_REASON = "行を選ぶと操作できます";

/**
 * 一括操作のボタンに渡す押せない理由。行を選んでいなければ NO_SELECTION_REASON、変更を送っている間はその旨を返す
 *
 * @example
 * <Button disabledReason={bulkActionDisabledReason(selected.length, mutation.isPending)} />
 */
export function bulkActionDisabledReason(
  selectedCount: number,
  pending: boolean,
): string | undefined {
  if (selectedCount === 0) return NO_SELECTION_REASON;
  return pending ? "変更が終わると操作できます" : undefined;
}

interface BulkActionBarProps {
  /** 操作のまとまりの名前 */
  label: string;
  selectedCount: number;
  /** 行を選んでいない間に示す一覧の件数。取得前と取得の失敗では undefined */
  total: number | undefined;
  /** 一覧を初めて取得している間は、件数の代わりにスケルトンを置く */
  loading: boolean;
  onClear: () => void;
  /** 選んだ行への操作（size="sm" の Button やメニュー）。押せない理由は bulkActionDisabledReason で付ける */
  children: React.ReactNode;
}

/**
 * 表のツールバーに置く、選んだ行への一括操作の枠。件数・操作・「選択を解除」を 1 行に並べる。
 * 行を選んでいない間も操作は同じ位置に置いて押せなくし、件数の欄には一覧の件数を示す
 *
 * @example
 * <BulkActionBar label="選択した行の一括変更" selectedCount={n} total={query.data?.total} loading={query.isPending} onClear={clear}>
 *   <Button size="sm" variant="secondary" disabledReason={bulkActionDisabledReason(n, false)}>担当者</Button>
 * </BulkActionBar>
 */
export const BulkActionBar: React.FC<BulkActionBarProps> = ({
  label,
  selectedCount,
  total,
  loading,
  onClear,
  children,
}) => (
  // 折り返すと選んだ・外したでツールバーの高さが変わるので、1 行に収める。
  // fieldset の既定の min-inline-size（min-content）は外し、収まらないときは TableToolbar の折り返しに任せる
  <fieldset aria-label={label} className="flex min-h-8 min-w-0 flex-nowrap items-center gap-2">
    {/* 選ぶ・外すで後ろのボタンが動かないよう、件数の欄は「100件を選択中」（1 ページの上限）が入る幅を保つ */}
    <span className="min-w-28 text-sm whitespace-nowrap tabular-nums">
      {selectedCount > 0 ? (
        <span className="font-medium text-text-primary">{selectedCount}件を選択中</span>
      ) : total !== undefined ? (
        <span className="text-text-secondary">{total}件</span>
      ) : (
        loading && <Skeleton className="h-4 w-12" />
      )}
    </span>
    {/* 分割表示の本文の列（約 26rem）のように狭い表では件数の後ろの区切り線を省き、1 行に収める。
        アイコンだけになる「選択を解除」の前の区切り線は残し、直前のメニューと分けて見せる */}
    <span className="contents @max-xl:hidden">
      <ToolbarDivider />
    </span>
    {children}
    <ToolbarDivider />
    <Button
      size="sm"
      variant="secondary"
      icon={ActionIcons.close}
      aria-label="選択を解除"
      aria-keyshortcuts="Escape"
      tooltip="選択を解除"
      disabledReason={bulkActionDisabledReason(selectedCount, false)}
      className="@max-xl:w-8 @max-xl:px-0"
      onClick={onClear}
    >
      <span data-tooltip-label className="@max-xl:hidden">
        選択を解除
      </span>
      <span aria-hidden="true" className="font-normal text-text-secondary @max-xl:hidden">
        (Esc)
      </span>
    </Button>
  </fieldset>
);
