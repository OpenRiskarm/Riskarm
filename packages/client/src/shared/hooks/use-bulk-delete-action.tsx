import type React from "react";
import { ActionIcons } from "../components/action-icons";
import { useConfirm } from "../components/confirm-dialog";
import { deleteConfirmBody } from "./use-confirm-delete-action";

type ShowResult = (message: string, options?: { undo?: () => void }) => void;

/** 一括操作の対象の行。name は確認に出す名前 */
export interface BulkDeleteItem {
  id: number;
  name: string;
}

/** 名前を題名に並べる件数の上限。超えたら題名は件数にし、名前は本文に並べる */
const NAMES_IN_TITLE = 3;
/** 本文に並べる名前の上限。残りは件数で示す */
const NAMES_IN_BODY = 10;

const NameList: React.FC<{ items: readonly BulkDeleteItem[] }> = ({ items }) => {
  const rest = items.length - NAMES_IN_BODY;
  return (
    <ul>
      {items.slice(0, NAMES_IN_BODY).map((item) => (
        <li key={item.id} className="truncate" title={item.name}>
          {item.name}
        </li>
      ))}
      {rest > 0 && <li>ほか{rest}件</li>}
    </ul>
  );
};

/**
 * 一括操作（削除、復元）の確認の題名と、本文に並べる名前の一覧。
 * 1 件なら題名は行のメニューの操作と同じ文になる。題名に名前を並べたときは names を null にする
 *
 * @example
 * const { title, names } = bulkConfirmText("ドメイン", "復元", items);
 */
export const bulkConfirmText = (
  noun: string,
  verb: string,
  items: readonly BulkDeleteItem[],
): { title: string; names: React.ReactNode } =>
  items.length > NAMES_IN_TITLE
    ? {
        title: `選択した${items.length}件の${noun}を${verb}してもよろしいですか？`,
        names: <NameList items={items} />,
      }
    : {
        title: `${noun}${items.map((item) => `「${item.name}」`).join("")}を${verb}してもよろしいですか？`,
        names: null,
      };

export interface BulkDeleteActionOptions {
  /** 確認とトーストの文に使う名前（「遷移フロー」など） */
  noun: string;
  /** 削除を送り、削除した行の id を返す（mutation の mutateAsync） */
  remove: (ids: number[]) => Promise<{ deletedIds: number[] }>;
  /** 削除した行を元に戻す。省略すると元に戻せない削除として確認し、トーストに元に戻す操作を添えない */
  restore?: (ids: number[]) => void;
  /** 結果を出すトースト（createBulkUndoToast で作ったもの） */
  toast: { begin: () => ShowResult };
  /** 確認の本文。名前の一覧の後に置く。元に戻せない削除では、次の行に元に戻せないことを書く */
  body?: string;
  /** 削除が終わったとき。削除のボタンを押したときの描画で作った関数を渡す。失敗したときは呼ばない（選択を残してやり直せるようにする） */
  onApplied: () => void;
}

/**
 * 選んだ行を確認のうえまとめて削除し、結果をトーストで示す関数を返す。
 * 確認では削除する行の名前を示す（行のメニューの削除と同じ文にする）。
 * すでに削除されていた行は数えず、送った件数と違えばその旨を示す
 *
 * @example
 * const remove = useBulkDeleteAction({ noun: "遷移フロー", remove: bulkDelete.mutateAsync, restore: undo.mutate, toast: bulkDeleteToast, onApplied });
 * <Button onClick={() => void remove(flows.map((f) => ({ id: f.id, name: f.name })))}>削除</Button>
 */
export function useBulkDeleteAction({
  noun,
  remove,
  restore,
  toast,
  body,
  onApplied,
}: BulkDeleteActionOptions): (items: readonly BulkDeleteItem[]) => Promise<void> {
  const confirm = useConfirm();
  return async (items) => {
    const ids = items.map((item) => item.id);
    const { title, names } = bulkConfirmText(noun, "削除", items);
    const confirmed = await confirm({
      title,
      body: deleteConfirmBody([names, body], !restore),
      confirmLabel: "削除",
      danger: true,
      icon: ActionIcons.delete,
    });
    if (!confirmed) return;
    const showResult = toast.begin();
    let deletedIds: number[];
    try {
      ({ deletedIds } = await remove(ids));
    } catch {
      // 通知と記録は MutationCache が行う
      return;
    }
    onApplied();
    showResult(
      deletedIds.length === ids.length
        ? `${deletedIds.length}件の${noun}を削除しました`
        : `${ids.length}件中${deletedIds.length}件の${noun}を削除しました。残りはすでに削除されていました`,
      { undo: restore && deletedIds.length > 0 ? () => restore(deletedIds) : undefined },
    );
  };
}
