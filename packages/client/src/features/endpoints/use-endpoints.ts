import {
  type EndpointImportItem,
  type EndpointInput,
  type EndpointSummary,
  type EndpointUpdateResponse,
  endpointLabel,
} from "@riskarm/shared";
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { bulkDeleteMeta, bulkRestoreMeta } from "../../shared/api/bulk-undo";
import {
  authzKeys,
  endpointsKeys,
  flowsKeys,
  scanRunsKeys,
  testItemsKeys,
} from "../../shared/api/query-keys";
import { writeSavedData } from "../../shared/api/write-saved-data";
import type { ComboboxOption } from "../../shared/components/combobox-field";
import type { ListParams } from "../../shared/hooks/use-list-params";
import {
  bulkUndoRequests,
  testItemBulkToast,
  useUndoBulkUpdateMutation,
} from "../test-items/use-test-items";
import {
  bulkDeleteEndpointsApi,
  bulkRestoreEndpointsApi,
  createEndpointApi,
  deleteEndpointApi,
  fetchEndpointApi,
  fetchEndpointOptionsApi,
  fetchEndpointsApi,
  importEndpointsApi,
  restoreEndpointApi,
  type UpdateEndpointParams,
  updateEndpointApi,
} from "./api";

/**
 * エンドポイントの一覧を取り直す。それから作る診断項目のマトリクス・一覧と認可マトリクス、スキャン記録の対象は、
 * 別のタブにあって表示していないことが多い。無効化だけでは次に開いたとき古い内容が先に出るので、
 * キャッシュを初期状態に戻す（表示中のものは取り直す）。返すのはエンドポイントの一覧を取り直し終える Promise
 */
function invalidateDomainEndpoints(queryClient: QueryClient, domainId: number) {
  const refetched = queryClient.invalidateQueries({ queryKey: endpointsKeys.domain(domainId) });
  for (const queryKey of [
    testItemsKeys.matrix(domainId),
    testItemsKeys.domainLists(domainId),
    testItemsKeys.users(),
    authzKeys.domain(domainId),
    scanRunsKeys.domain(domainId),
  ]) {
    queryClient.resetQueries({ queryKey });
  }
  // 遷移フローのステップは、エンドポイントの表示名と削除済みかどうかを表示する
  queryClient.invalidateQueries({ queryKey: flowsKeys.details() });
  return refetched;
}

/** deleted に "include" を渡すと、削除済みの行も合わせて取得する（管理者だけ） */
export function useEndpointsQuery(domainId: number, params: ListParams, deleted?: "include") {
  return useQuery({
    queryKey: endpointsKeys.list(domainId, params, deleted),
    queryFn: () => fetchEndpointsApi(domainId, params, { deleted }),
    placeholderData: keepPreviousData,
  });
}

export function useEndpointOptionsQuery(domainId: number) {
  return useQuery({
    queryKey: endpointsKeys.options(domainId),
    queryFn: () => fetchEndpointOptionsApi(domainId),
  });
}

/** 保存済みの値が指すエンドポイント（Finding の発生箇所など）。オリジンはサーバーで補ってある */
type SavedEndpointRef = Omit<EndpointSummary, "id"> & { endpointId: number };

const NO_SAVED_ENDPOINTS: readonly SavedEndpointRef[] = [];

/** 選択欄の値が選択肢に無い（isMissing）ときに欄の下に出す */
export const MISSING_ENDPOINT = "削除されたエンドポイントです。選び直してください";

/**
 * エンドポイントの選択欄の選択肢。有効なエンドポイントに、保存済みの値が指す削除済みのものを加える。
 * 表示名は詳細画面と同じく、オリジンをドメインの URL で補った「METHOD origin+path」。
 * isMissing は下書きの復元や他の人の削除で選択肢に無くなった値か（読み込みが終わってから判定する）。
 */
export function useEndpointChoiceOptions(
  domainId: number,
  saved: readonly SavedEndpointRef[] = NO_SAVED_ENDPOINTS,
) {
  const optionsQuery = useEndpointOptionsQuery(domainId);
  const options = useMemo<ComboboxOption[]>(() => {
    // 表示名はサーバーがオリジンを補って付ける
    const active = (optionsQuery.data ?? []).map((option) => ({
      value: String(option.id),
      label: option.label,
    }));
    const activeIds = new Set(active.map((option) => option.value));
    const removed = saved
      .filter((endpoint) => !activeIds.has(String(endpoint.endpointId)))
      .map((endpoint) => ({
        value: String(endpoint.endpointId),
        label: `${endpointLabel(endpoint)}（削除済み）`,
      }));
    return [...active, ...new Map(removed.map((option) => [option.value, option])).values()];
  }, [optionsQuery.data, saved]);
  const values = new Set(options.map((option) => option.value));
  const isMissing = (value: string) => optionsQuery.isSuccess && value !== "" && !values.has(value);
  return { optionsQuery, options, isMissing };
}

export function useEndpointQuery(id: number | null) {
  return useQuery({
    queryKey: endpointsKeys.detail(id ?? 0),
    queryFn: () => fetchEndpointApi(id ?? 0),
    enabled: id !== null && id > 0,
  });
}

export function useCreateEndpointMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: EndpointInput) => createEndpointApi(domainId, params),
    meta: {
      successMessage: "エンドポイントを追加しました",
      errorMessage: "エンドポイントの追加に失敗しました",
      handledErrorStatuses: [409],
    },
    onSuccess: () => {
      // 保存の完了を一覧の取り直しで遅らせない
      invalidateDomainEndpoints(queryClient, domainId);
    },
  });
}

export function useUpdateEndpointMutation(domainId: number) {
  const queryClient = useQueryClient();
  const undoTestItems = useUndoBulkUpdateMutation(domainId);
  return useMutation({
    mutationFn: ({ id, params }: { id: number; params: UpdateEndpointParams }) =>
      updateEndpointApi(id, params),
    meta: {
      // 診断項目の担当者を変えたときは、元に戻す操作を添えた通知を onSuccess で出す
      successMessage: ({ changedTestItems }: EndpointUpdateResponse) =>
        changedTestItems?.length ? undefined : "エンドポイントを更新しました",
      errorMessage: "エンドポイントの更新に失敗しました",
      handledErrorStatuses: [409],
    },
    onMutate: () => testItemBulkToast.begin(),
    onSuccess: (updated, _variables, showResult) => {
      invalidateDomainEndpoints(queryClient, domainId);
      const changed = updated.changedTestItems ?? [];
      if (changed.length > 0) {
        const ids = changed.map((item) => item.id);
        // 一覧・マトリクス・担当診断項目の一覧は invalidateDomainEndpoints が無効化する。詳細の担当者も変わる
        for (const id of ids) {
          queryClient.invalidateQueries({ queryKey: testItemsKeys.detail(id) });
        }
        const requests = bulkUndoRequests("assigneeUserId", changed, ids);
        showResult(`エンドポイントを更新し、診断項目${ids.length}件の担当者を変更しました`, {
          undo: () => undoTestItems.mutate(requests),
          changed: { field: "assigneeUserId", ids },
        });
      }
      return writeSavedData(queryClient, endpointsKeys.detail(updated.id), updated);
    },
  });
}

export function useImportEndpointsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (endpoints: EndpointImportItem[]) => importEndpointsApi(domainId, endpoints),
    // 件数はインポートの結果の画面に出るので、成功の通知は出さない
    meta: {
      errorMessage: "エンドポイントのインポートに失敗しました",
    },
    onSuccess: () => {
      // 保存の完了を一覧の取り直しで遅らせない
      invalidateDomainEndpoints(queryClient, domainId);
    },
  });
}

export function useDeleteEndpointMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteEndpointApi(id),
    meta: {
      successMessage: "エンドポイントを削除しました",
      errorMessage: "エンドポイントの削除に失敗しました",
    },
    onSuccess: (_result, id) => {
      invalidateDomainEndpoints(queryClient, domainId);
      queryClient.invalidateQueries({ queryKey: endpointsKeys.detail(id) });
    },
  });
}

export function useRestoreEndpointMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => restoreEndpointApi(id),
    meta: {
      successMessage: "エンドポイントを復元しました",
      errorMessage: "エンドポイントの復元に失敗しました",
    },
    // 一覧を取り直し終えてから mutate の onSuccess を呼ぶ（復元した行を有効な行として示してから強調する）
    onSuccess: (restored) => {
      queryClient.setQueryData(endpointsKeys.detail(restored.id), restored);
      return invalidateDomainEndpoints(queryClient, domainId);
    },
  });
}

/** 選んだエンドポイントをまとめて削除する。成功の通知は、元に戻す操作を添えて画面側が出す */
export function useBulkDeleteEndpointsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeleteEndpointsApi(ids),
    meta: bulkDeleteMeta("エンドポイント"),
    onSuccess: ({ deletedIds }) => {
      invalidateDomainEndpoints(queryClient, domainId);
      for (const id of deletedIds) {
        queryClient.invalidateQueries({ queryKey: endpointsKeys.detail(id) });
      }
    },
  });
}

/** 一括削除したエンドポイントを元に戻す */
export function useBulkRestoreEndpointsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkRestoreEndpointsApi(ids),
    meta: bulkRestoreMeta("エンドポイント", "undo"),
    onSettled: (_data, _error, ids) => {
      invalidateDomainEndpoints(queryClient, domainId);
      for (const id of ids) queryClient.invalidateQueries({ queryKey: endpointsKeys.detail(id) });
    },
  });
}
