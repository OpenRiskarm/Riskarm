import type { QueryClient, QueryKey, Updater } from "@tanstack/react-query";

/**
 * 保存の応答をキャッシュに書く。保存の前から取得中だった応答（保存前の内容を読んだもの）が後から届いて
 * 書いた内容を上書きしないよう、取得を取り消してから書き、取り消したときは保存の後の内容を取り直す。
 * 画面を開いた直後（mount 時の取得中）に保存した場合などに起こる
 */
export async function writeSavedData<T>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  updater: Updater<T | undefined, T | undefined>,
): Promise<void> {
  const fetching = queryClient.isFetching({ queryKey, exact: true }) > 0;
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData<T>(queryKey, updater);
  // 取り直しは待たない（画面の移動など、保存の後の操作を遅らせない）
  if (fetching) void queryClient.invalidateQueries({ queryKey, exact: true });
}
