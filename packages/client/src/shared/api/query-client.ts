import { INTERNAL_SERVER_ERROR } from "@riskarm/shared";
import { MutationCache, QueryCache, QueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "../components/toast";
import { ApiError, NetworkError } from "./client";

/**
 * mutation の `meta` に書く通知の内容。各ハンドラで toast を書かずに済むよう、
 * QueryClient の MutationCache が成功・失敗のたびに読む。
 *
 * @example
 * useMutation({
 *   mutationFn: createUserApi,
 *   meta: {
 *     successMessage: (_user, input: CreateUserInput) => `ユーザー「${input.username}」を追加しました`,
 *     errorMessage: "ユーザーの追加に失敗しました",
 *     handledErrorStatuses: [409], // 名前の重複は画面側で入力欄に表示する
 *   },
 * });
 */
// TanStack Query の mutationMeta は Record<string, unknown> を満たす必要がある
export interface MutationFeedback extends Record<string, unknown> {
  /**
   * 関数なら mutation の結果と引数から作る。引数の型は各 mutation 側で注釈する。
   * 関数が undefined を返したときは通知しない（画面の部品の横に保存の結果を示す操作など）
   */
  successMessage?: string | ((data: never, variables: never) => string | undefined);
  /** 何が失敗したか。対処方法は describeError が補う */
  errorMessage?: string;
  /** このステータスコードの ApiError は呼び出し側が個別に表示するので、通知しない */
  handledErrorStatuses?: readonly number[];
  /** ステータスコードだけでは決まらない、画面側が個別に表示するエラー。真を返したものは通知しない */
  isHandledError?: (error: unknown) => boolean;
}

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: MutationFeedback;
  }
}

/** 応答本文の { error } が想定外の例外の文面（INTERNAL_SERVER_ERROR）以外の理由を持つか */
function hasSpecificServerMessage(error: ApiError): boolean {
  const body = error.data;
  if (typeof body !== "object" || body === null || !("error" in body)) return false;
  const message = (body as { error: unknown }).error;
  return typeof message === "string" && message.trim() !== "" && message !== INTERNAL_SERVER_ERROR;
}

/** 失敗の通知に添える、ユーザーが次に何をすればよいかの文 */
export function describeError(error: unknown): string {
  if (error instanceof NetworkError) {
    return "サーバーに接続できません。ネットワークを確認して再試行してください";
  }
  if (error instanceof ApiError) {
    // サーバーが理由を返した 5xx（PDF 生成が無効など）はその理由を見せる
    if (error.status >= 500 && !hasSpecificServerMessage(error)) {
      return "サーバーでエラーが発生しました。時間をおいて再試行してください";
    }
    if (error.status === 401) return "ログインし直してください";
  }
  return error instanceof Error ? error.message : String(error);
}

export interface DeleteOptions {
  /** 削除の後に、削除した記録を表示中の画面から移る（詳細画面など） */
  leavesPage?: boolean;
}

/**
 * 削除した記録のクエリをキャッシュから消す。leavesPage のときは、表示中の画面を離れてから消す。
 * 直ちに消すと遷移の前の再描画でクエリが作り直され、削除した記録を取り直して 404 になる。
 * 一覧のパネルのように画面に留まるときは直ちに消し、パネルの記録を削除後の状態で取り直す
 *
 * @example
 * onSuccess: (_, id) => removeDeletedQueries(queryClient, findingsKeys.detail(id), { leavesPage }),
 */
export function removeDeletedQueries(
  queryClient: QueryClient,
  queryKey: QueryKey,
  { leavesPage = false }: DeleteOptions = {},
): void {
  if (!leavesPage) {
    queryClient.removeQueries({ queryKey });
    return;
  }
  const cache = queryClient.getQueryCache();
  for (const query of cache.findAll({ queryKey })) {
    if (query.getObserversCount() === 0) {
      cache.remove(query);
      continue;
    }
    const unsubscribe = cache.subscribe((event) => {
      if (event.query !== query) return;
      if (event.type === "removed") unsubscribe();
      if (event.type === "observerRemoved" && query.getObserversCount() === 0) {
        unsubscribe();
        cache.remove(query);
      }
    });
  }
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    // 画面には ErrorState で原因を出すので、ここでは調査用の詳細だけを残す
    queryCache: new QueryCache({
      onError: (error, query) => console.error("データの取得に失敗しました", query.queryKey, error),
    }),
    mutationCache: new MutationCache({
      onSuccess: (data, variables, _context, mutation) => {
        const message = mutation.meta?.successMessage;
        const text =
          typeof message === "function" ? message(data as never, variables as never) : message;
        if (text !== undefined) toast.success(text);
      },
      onError: (error, _variables, _context, mutation) => {
        const meta = mutation.meta;
        const handled =
          (error instanceof ApiError && meta?.handledErrorStatuses?.includes(error.status)) ||
          meta?.isHandledError?.(error);
        if (handled) {
          // 画面側が表示するので通知はしないが、調査用に残す
          console.warn("画面側で扱うエラー", error);
          return;
        }
        const title = meta?.errorMessage ?? "処理に失敗しました";
        console.error(title, error);
        toast.error(title, { description: describeError(error) });
      },
    }),
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}
