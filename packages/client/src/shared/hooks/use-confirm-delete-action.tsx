import type React from "react";
import { ActionIcons } from "../components/action-icons";
import { type ConfirmOptions, useConfirm } from "../components/confirm-dialog";
import type { RowAction } from "../components/row-actions-menu";

/**
 * 削除の確認の本文。元に戻せない削除は、最後の行に「元に戻せません。」を書く。
 * 2 つの文をつなげて折り返すと語の途中で切れるので、文ごとに行を分ける。書くことが無ければ undefined
 */
export function deleteConfirmBody(
  lines: readonly React.ReactNode[],
  irreversible = false,
): React.ReactNode {
  const shown = [...lines, irreversible && "元に戻せません。"].filter(
    (line) => line !== undefined && line !== null && line !== false && line !== "",
  );
  if (shown.length === 0) return undefined;
  // 行は並べ替えないので、位置を key にする
  // biome-ignore lint/suspicious/noArrayIndexKey: 行の順は変わらない
  return shown.map((line, index) => <div key={index}>{line}</div>);
}

export interface ConfirmDeleteOptions
  extends Pick<ConfirmOptions, "title" | "body" | "typeToConfirm" | "returnFocusTo"> {
  /** 元に戻せない削除（削除済みアイテムに残らない）。本文の後に元に戻せないことを書く */
  irreversible?: boolean;
  /** 確認で削除を選んだときに呼ぶ */
  onConfirm: () => unknown;
  /** 確認を取り消したときに呼ぶ */
  onCancel?: () => void;
}

export interface ConfirmDeleteActionOptions extends ConfirmDeleteOptions {
  /** 削除中。メニューの項目を処理中の表示にする */
  pending: boolean;
}

/**
 * 削除の確認を出し、削除を選んだら onConfirm を呼ぶ関数を返す。削除のボタンで使う。
 * 名前の入力（typeToConfirm）は、元に戻せない削除（ユーザーなど）にだけ付ける
 *
 * @example
 * const confirmDelete = useConfirmDelete();
 * <IconButton icon={ActionIcons.delete} label="削除" onClick={() => confirmDelete({
 *   title: `ファイル「${file.filename}」を削除してもよろしいですか？`,
 *   onConfirm: () => remove.mutate(file),
 * })} />
 */
export function useConfirmDelete(): (options: ConfirmDeleteOptions) => Promise<void> {
  const confirm = useConfirm();
  return async ({ onConfirm, onCancel, body, irreversible, ...confirmOptions }) => {
    const confirmed = await confirm({
      ...confirmOptions,
      body: deleteConfirmBody([body], irreversible),
      confirmLabel: "削除",
      icon: ActionIcons.delete,
      danger: true,
    });
    if (confirmed) await onConfirm();
    else onCancel?.();
  };
}

/**
 * 確認のうえ削除する「…」メニューの項目を作る関数を返す。確認は useConfirmDelete と同じ
 *
 * @example
 * const deleteAction = useConfirmDeleteAction();
 * items.push(deleteAction({
 *   title: `ドメイン「${domain.name}」を削除してもよろしいですか？`,
 *   pending: deleteMutation.isPending,
 *   onConfirm: () => deleteMutation.mutate(domain.id),
 * }));
 */
export function useConfirmDeleteAction(): (
  options: ConfirmDeleteActionOptions,
) => RowAction & { onSelect: () => void } {
  const confirmDelete = useConfirmDelete();
  return ({ pending, ...options }) => ({
    label: "削除",
    icon: ActionIcons.delete,
    danger: true,
    pending,
    onSelect: () => confirmDelete(options),
  });
}
