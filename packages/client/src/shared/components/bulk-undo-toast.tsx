import { Button } from "./button";
import { toast } from "./toast";

/** createBulkUndoToast で作ったトーストを閉じる関数。インスタンスはモジュールの定数として作るので増え続けない */
const dismissers: (() => void)[] = [];
/** dismissAllBulkUndoToasts で進める。進んだ後に届いた一括操作の結果は、前のセッションのものとして出さない */
let sessionGeneration = 0;

/**
 * 一括操作のトーストをすべて閉じ、元に戻す対象も忘れる。
 * ログアウトの後に同じタブで次のユーザーが、前のユーザーの一括操作を元に戻せないようにする
 *
 * @example
 * dismissAllBulkUndoToasts(); // セッションを消すときに呼ぶ
 */
export function dismissAllBulkUndoToasts() {
  sessionGeneration++;
  for (const dismiss of dismissers) dismiss();
}

interface BulkResultOptions<F extends string> {
  /** 「元に戻す」で呼ぶ。省略すると（変えた行が無いときなど）元に戻す操作を出さない */
  undo?: () => void;
  /** 元に戻すときに変更前の値へ戻す欄と行。削除の取り消しのように欄を戻さない操作では省略する */
  changed?: { field: F; ids: readonly number[] };
}

/**
 * 一括操作の結果と「元に戻す」を出すトースト。同じ id で出し直すので、元に戻せるのは最新の一括操作だけになる。
 * 一括操作で変えた行の同じ欄を個別に変えるときは dismissForRowChange でトーストを閉じる
 * （元に戻すと、個別に変えた値まで変更前の値で上書きするため）
 *
 * 結果を出す関数は一括操作を始める前に begin で受け取る。
 * 応答を待つ間にログアウトすると、その関数は何もしない（次のユーザーに前のユーザーの操作を元に戻させない）
 *
 * @example
 * const bulkToast = createBulkUndoToast<"assignee" | "reviewer">("findings-bulk");
 * const showResult = bulkToast.begin();
 * const { changes } = await mutation.mutateAsync(input);
 * showResult("2件の担当者を「admin」にしました", { undo: () => undo.mutate(requests), changed: { field: "assignee", ids: [1, 2] } });
 * bulkToast.dismissForRowChange(1, ["assignee"]); // 行の担当者を個別に変える前に呼ぶ
 */
export function createBulkUndoToast<F extends string>(toastId: string) {
  let undoTarget: { field: F; ids: ReadonlySet<number> } | undefined;
  dismissers.push(() => {
    toast.dismiss(toastId);
    undoTarget = undefined;
  });
  const show = (message: string, { undo, changed }: BulkResultOptions<F> = {}) => {
    undoTarget = undo && changed && { field: changed.field, ids: new Set(changed.ids) };
    toast.success(message, {
      id: toastId,
      duration: 10_000,
      // sonner の既定の action ボタンはアプリのボタンと見た目が違うので、Button を渡す
      action: undo && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            toast.dismiss(toastId);
            undoTarget = undefined;
            undo();
          }}
        >
          元に戻す
        </Button>
      ),
    });
  };
  return {
    /** 一括操作を始める前に呼ぶ。返す関数で結果を出す。呼んだ後にログアウトしていたら何もしない */
    begin() {
      const generation = sessionGeneration;
      return (...args: Parameters<typeof show>) => {
        if (generation === sessionGeneration) show(...args);
      };
    },
    /** 行 rowId の fields を個別に変えるとき。一括操作で変えた行の同じ欄なら、元に戻す操作ごとトーストを閉じる */
    dismissForRowChange(rowId: number, fields: readonly string[]) {
      if (!undoTarget?.ids.has(rowId) || !fields.includes(undoTarget.field)) return;
      toast.dismiss(toastId);
      undoTarget = undefined;
    },
  };
}
