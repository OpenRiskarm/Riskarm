import type { DomainImportRow } from "@riskarm/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bulkDeleteMeta, bulkRestoreMeta } from "../../shared/api/bulk-undo";
import { domainsKeys, invalidateFindingLists } from "../../shared/api/query-keys";
import type { ListParams } from "../../shared/hooks/use-list-params";
import {
  bulkCreateDomainsApi,
  bulkDeleteDomainsApi,
  bulkRestoreDomainsApi,
  type CreateDomainParams,
  createDomainApi,
  deleteDomainApi,
  fetchDomainApi,
  fetchDomainOptionsApi,
  fetchDomainsApi,
  restoreDomainApi,
  type UpdateDomainParams,
  updateDomainApi,
} from "./api";

export function useDomainsQuery(params: ListParams, deleted?: "only") {
  return useQuery({
    queryKey: domainsKeys.list(params, deleted),
    queryFn: () => fetchDomainsApi(params, { deleted }),
    placeholderData: keepPreviousData,
  });
}

/** enabled: ドメインの候補を出す欄が隠れている画面では false にして取得しない */
export function useDomainOptionsQuery({ enabled = true } = {}) {
  return useQuery({ queryKey: domainsKeys.options(), queryFn: fetchDomainOptionsApi, enabled });
}

/** refetchOnWindowFocus: 別のタブでドメインを編集して戻ったときに取り直す画面で指定する */
export function useDomainQuery(id: number, { refetchOnWindowFocus = false } = {}) {
  return useQuery({
    queryKey: domainsKeys.detail(id),
    queryFn: () => fetchDomainApi(id),
    enabled: !Number.isNaN(id) && id > 0,
    refetchOnWindowFocus,
  });
}

export function useCreateDomainMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: CreateDomainParams) => createDomainApi(params),
    meta: {
      successMessage: "ドメインを追加しました",
      errorMessage: "ドメインの追加に失敗しました",
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: domainsKeys.all });
    },
  });
}

export function useUpdateDomainMutation(id: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: UpdateDomainParams) => updateDomainApi(id, params),
    meta: {
      successMessage: "ドメイン情報を更新しました",
      errorMessage: "ドメイン情報の更新に失敗しました",
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: domainsKeys.lists() });
      queryClient.invalidateQueries({ queryKey: domainsKeys.detail(id) });
      // Finding の一覧はドメイン名を表示するので、名前の変更を反映させる
      invalidateFindingLists(queryClient);
    },
  });
}

export function useDeleteDomainMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => deleteDomainApi(id),
    meta: {
      successMessage: "ドメインを削除しました",
      errorMessage: "ドメインの削除に失敗しました",
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: domainsKeys.all });
      invalidateFindingLists(queryClient);
    },
  });
}

export function useRestoreDomainMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => restoreDomainApi(id),
    meta: {
      successMessage: "ドメインを復元しました",
      errorMessage: "ドメインの復元に失敗しました",
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: domainsKeys.all });
      invalidateFindingLists(queryClient);
    },
  });
}

export function useBulkCreateDomainsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (rows: DomainImportRow[]) => bulkCreateDomainsApi(rows),
    // 件数はインポートの結果の画面に出るので、成功の通知は出さない
    meta: {
      errorMessage: "ドメインのインポートに失敗しました",
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: domainsKeys.all });
    },
  });
}

/** 選んだドメインをまとめて削除する。成功の通知は、元に戻す操作を添えて画面側が出す */
export function useBulkDeleteDomainsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeleteDomainsApi(ids),
    meta: bulkDeleteMeta("ドメイン"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: domainsKeys.all });
      invalidateFindingLists(queryClient);
    },
  });
}

/** 削除済みのドメインをまとめて復元する。purpose は通知の文を選ぶ（bulkRestoreMeta） */
export function useBulkRestoreDomainsMutation(purpose: "undo" | "restore") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkRestoreDomainsApi(ids),
    meta: bulkRestoreMeta("ドメイン", purpose),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: domainsKeys.all });
      invalidateFindingLists(queryClient);
    },
  });
}
