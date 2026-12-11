import type { FindingFlow, FlowInput, FlowResponse, UpdateFlowInput } from "@riskarm/shared";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { bulkDeleteMeta, bulkRestoreMeta } from "../../shared/api/bulk-undo";
import { findingsKeys, flowsKeys, testItemsKeys } from "../../shared/api/query-keys";
import { writeSavedData } from "../../shared/api/write-saved-data";
import type { ComboboxOption } from "../../shared/components/combobox-field";
import {
  bulkDeleteFlowsApi,
  bulkRestoreFlowsApi,
  createFlowApi,
  deleteFlowApi,
  fetchFlowApi,
  fetchFlowsApi,
  restoreFlowApi,
  updateFlowApi,
} from "./api";

/**
 * 遷移フローの一覧を取り直す。診断項目のマトリクス・一覧・詳細と Finding の詳細は、遷移フローの名前と削除済みかどうかを表示する。
 * マトリクスと一覧は別のタブにあることが多いので、エンドポイントの変更と同じくキャッシュを初期状態に戻す。
 * 返すのは遷移フローの一覧を取り直し終える Promise
 */
function invalidateDomainFlows(queryClient: QueryClient, domainId: number) {
  const refetched = queryClient.invalidateQueries({ queryKey: flowsKeys.domain(domainId) });
  for (const queryKey of [
    testItemsKeys.matrix(domainId),
    testItemsKeys.domainLists(domainId),
    testItemsKeys.users(),
  ]) {
    queryClient.resetQueries({ queryKey });
  }
  queryClient.invalidateQueries({ queryKey: testItemsKeys.details() });
  queryClient.invalidateQueries({ queryKey: findingsKeys.details() });
  return refetched;
}

/** deleted に "include" を渡すと、削除済みの遷移フローも合わせて取得する（管理者だけ） */
export function useFlowsQuery(domainId: number, deleted?: "include") {
  return useQuery({
    queryKey: flowsKeys.list(domainId, deleted),
    queryFn: () => fetchFlowsApi(domainId, deleted),
  });
}

export const MISSING_FLOW = "削除された遷移フローです。外してください";

const NO_SAVED_FLOWS: readonly FindingFlow[] = [];

/**
 * Finding に紐づける遷移フローの選択肢。有効な遷移フローに、保存済みの値が指す削除済みのものを加える。
 * 選んだ後にほかの人が削除した値も、欄に出して外せるよう選択肢に加え、isMissing で判定する
 * （読み込みが終わってから判定する）
 *
 * @param selected 欄で選んでいる遷移フローの ID
 */
export function useFlowChoiceOptions(
  domainId: number,
  saved: readonly FindingFlow[] = NO_SAVED_FLOWS,
  selected: readonly number[] = [],
) {
  const flowsQuery = useFlowsQuery(domainId);
  const known = useMemo<ComboboxOption[]>(() => {
    const active = (flowsQuery.data ?? []).map((flow) => ({
      value: String(flow.id),
      label: flow.name,
    }));
    const activeIds = new Set(active.map((option) => option.value));
    const removed = saved
      .filter((flow) => !activeIds.has(String(flow.id)))
      // 一覧の読み込み中や取得の失敗では、サーバーが返した削除の状態で示す
      .map((flow) => ({
        value: String(flow.id),
        label: flow.deleted || flowsQuery.isSuccess ? `${flow.name}（削除済み）` : flow.name,
      }));
    return [...active, ...removed];
  }, [flowsQuery.data, flowsQuery.isSuccess, saved]);
  const knownValues = new Set(known.map((option) => option.value));
  const isMissing = (value: string) => flowsQuery.isSuccess && !knownValues.has(value);
  const missing = selected.map(String).filter(isMissing);
  const options =
    missing.length === 0
      ? known
      : [...known, ...missing.map((value) => ({ value, label: "削除された遷移フロー" }))];
  return { flowsQuery, options, isMissing };
}

export function useFlowQuery(id: number | null) {
  return useQuery({
    queryKey: flowsKeys.detail(id ?? 0),
    queryFn: () => fetchFlowApi(id ?? 0),
    enabled: id !== null && id > 0,
  });
}

export function useCreateFlowMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: FlowInput) => createFlowApi(domainId, params),
    meta: {
      successMessage: "遷移フローを追加しました",
      errorMessage: "遷移フローの追加に失敗しました",
    },
    onSuccess: (created) => {
      // 作成した遷移フローのパネルを開き直すので、取り直さずに表示する
      queryClient.setQueryData(flowsKeys.detail(created.id), created);
      invalidateDomainFlows(queryClient, domainId);
    },
  });
}

export function useUpdateFlowMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, params }: { id: number; params: UpdateFlowInput }) =>
      updateFlowApi(id, params),
    // 保存の結果はフォームの下端に、version の競合はフォームの上に出す
    meta: { errorMessage: "遷移フローの更新に失敗しました", handledErrorStatuses: [409] },
    onSuccess: (updated) => {
      invalidateDomainFlows(queryClient, domainId);
      return writeSavedData<FlowResponse>(queryClient, flowsKeys.detail(updated.id), updated);
    },
  });
}

export function useDeleteFlowMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteFlowApi(id),
    meta: {
      successMessage: "遷移フローを削除しました",
      errorMessage: "遷移フローの削除に失敗しました",
    },
    onSuccess: (_result, id) => {
      invalidateDomainFlows(queryClient, domainId);
      queryClient.invalidateQueries({ queryKey: flowsKeys.detail(id) });
    },
  });
}

export function useRestoreFlowMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => restoreFlowApi(id),
    meta: {
      successMessage: "遷移フローを復元しました",
      errorMessage: "遷移フローの復元に失敗しました",
    },
    // 一覧を取り直し終えてから mutate の onSuccess を呼ぶ（復元した行を有効な行として示してから強調する）
    onSuccess: (restored) => {
      queryClient.setQueryData(flowsKeys.detail(restored.id), restored);
      return invalidateDomainFlows(queryClient, domainId);
    },
  });
}

/** 選んだ遷移フローをまとめて削除する。成功の通知は、元に戻す操作を添えて画面側が出す */
export function useBulkDeleteFlowsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeleteFlowsApi(ids),
    meta: bulkDeleteMeta("遷移フロー"),
    onSuccess: () => {
      invalidateDomainFlows(queryClient, domainId);
      queryClient.invalidateQueries({ queryKey: flowsKeys.details() });
    },
  });
}

/** 一括削除した遷移フローを元に戻す */
export function useBulkRestoreFlowsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkRestoreFlowsApi(ids),
    meta: bulkRestoreMeta("遷移フロー", "undo"),
    onSettled: () => {
      invalidateDomainFlows(queryClient, domainId);
      queryClient.invalidateQueries({ queryKey: flowsKeys.details() });
    },
  });
}
