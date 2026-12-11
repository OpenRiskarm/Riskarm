import { apiFetch } from "./client";
import { describeError } from "./query-client";

/**
 * 一括変更を元に戻すために、変更前の値が同じ行の id をまとめる。並びは値が最初に現れた順。
 * 未割当（null）も 1 つの値として扱う
 *
 * @example
 * groupIdsByPrevious([{ id: 1, previous: 2 }, { id: 2, previous: null }, { id: 3, previous: 2 }])
 * // => [{ previous: 2, ids: [1, 3] }, { previous: null, ids: [2] }]
 */
export function groupIdsByPrevious<V>(
  changes: readonly { id: number; previous: V }[],
): { previous: V; ids: number[] }[] {
  const groups = Map.groupBy(changes, (change) => change.previous);
  return [...groups].map(([previous, items]) => ({
    previous,
    ids: items.map((item) => item.id),
  }));
}

/**
 * 元に戻す要求を順に送り、戻した行の id を返す。途中で失敗したら残りは送らず、
 * それまでに戻した行があれば、その件数を含む Error を投げる（無ければ元のエラーを投げる）
 *
 * @param idsOf 要求が戻す行の id。全体の件数を示すのに使う
 * @param send 要求を送り、戻した行の id を返す
 * @example
 * const restoredIds = await sendUndoRequests(requests, (r) => r.testItemIds, async (r) => (await api(r)).updatedIds);
 */
export async function sendUndoRequests<R>(
  requests: readonly R[],
  idsOf: (request: R) => readonly number[],
  send: (request: R) => Promise<readonly number[]>,
): Promise<number[]> {
  const undoneIds: number[] = [];
  for (const request of requests) {
    try {
      undoneIds.push(...(await send(request)));
    } catch (error) {
      if (undoneIds.length === 0) throw error;
      const total = requests.reduce((sum, r) => sum + idsOf(r).length, 0);
      throw new Error(
        `${total}件中${undoneIds.length}件を元に戻しました。残りは元に戻せませんでした。${describeError(error)}`,
        { cause: error },
      );
    }
  }
  return undoneIds;
}

/**
 * 選んだ行の id を送る一括の削除・復元（`POST …/bulk/delete` など）
 *
 * @example
 * export const bulkDeleteFlowsApi = (ids: readonly number[]) =>
 *   postBulkIds<BulkDeleteResponse>("/api/flows/bulk/delete", ids);
 */
export function postBulkIds<T>(path: string, ids: readonly number[]): Promise<T> {
  return apiFetch<T>(path, { method: "POST", body: JSON.stringify({ ids }) });
}

/** 一括削除の mutation の meta。成功の通知は、元に戻す操作を添えて画面側が出す */
export const bulkDeleteMeta = (noun: string) => ({
  errorMessage: `${noun}の一括削除に失敗しました`,
});

/**
 * 一括復元の mutation の meta。undo は一括削除のトーストの「元に戻す」、restore は削除済みの画面の復元
 *
 * @example
 * meta: bulkRestoreMeta("遷移フロー", purpose)
 */
export const bulkRestoreMeta = (noun: string, purpose: "undo" | "restore") =>
  purpose === "undo"
    ? {
        successMessage: ({ restoredIds }: { restoredIds: number[] }) =>
          `${restoredIds.length}件を元に戻しました`,
        errorMessage: "一括削除を元に戻せませんでした",
      }
    : {
        successMessage: ({ restoredIds }: { restoredIds: number[] }, ids: readonly number[]) =>
          restoredIds.length === ids.length
            ? `${restoredIds.length}件の${noun}を復元しました`
            : `${ids.length}件中${restoredIds.length}件の${noun}を復元しました。残りは復元済みか、見つかりませんでした`,
        errorMessage: `${noun}の一括復元に失敗しました`,
      };
