import type { QueryClient } from "@tanstack/react-query";

/** 最後の更新が終わったら取り直す scope。テストごとの QueryClient で混ざらないよう分けて持つ */
const reservations = new WeakMap<QueryClient, Set<string>>();

function reservationsOf(queryClient: QueryClient): Set<string> {
  let scopes = reservations.get(queryClient);
  if (!scopes) {
    scopes = new Set();
    reservations.set(queryClient, scopes);
  }
  return scopes;
}

/** scope の中で送信中・待機中の mutation の数。onSettled の中では自身も数えられる */
export const pendingInScope = (queryClient: QueryClient, scopeId: string) =>
  queryClient.isMutating({ predicate: (mutation) => mutation.options.scope?.id === scopeId });

/**
 * scope の更新がすべて終わった時点で1回だけ取り直すよう予約する。
 * 失敗した更新や、更新の開始時に止めた・止めなかった取得があったときに呼ぶ
 */
export function reserveScopeRefetch(queryClient: QueryClient, scopeId: string): void {
  reservationsOf(queryClient).add(scopeId);
}

/**
 * mutation の onSettled で呼ぶ。scope の最後の更新で、予約があれば予約を消して refetch を実行する。
 * 続けて更新しているときに、全件の取得を更新ごとに繰り返さないため
 *
 * @example
 * onSettled: () =>
 *   refetchAfterLastInScope(queryClient, scopeId, () =>
 *     queryClient.invalidateQueries({ queryKey }),
 *   ),
 */
export function refetchAfterLastInScope(
  queryClient: QueryClient,
  scopeId: string,
  refetch: () => unknown,
): void {
  if (pendingInScope(queryClient, scopeId) > 1) return;
  if (reservationsOf(queryClient).delete(scopeId)) refetch();
}
