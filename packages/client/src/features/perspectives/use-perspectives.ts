import type { PerspectiveOption, PerspectiveSortKey, PerspectiveTarget } from "@riskarm/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { bulkDeleteMeta, bulkRestoreMeta } from "../../shared/api/bulk-undo";
import type { PerspectiveFilters } from "../../shared/api/list-filters";
import { type DeleteOptions, removeDeletedQueries } from "../../shared/api/query-client";
import { perspectivesKeys, templatesKeys } from "../../shared/api/query-keys";
import { writeSavedData } from "../../shared/api/write-saved-data";
import type { ImportResult } from "../../shared/components/import-wizard/types";
import type { ListParams } from "../../shared/hooks/use-list-params";
import { saveBlob } from "../../shared/utils/save-blob";
import {
  bulkDeletePerspectivesApi,
  bulkRestorePerspectivesApi,
  createPerspectiveApi,
  deletePerspectiveApi,
  exportPerspectivesApi,
  fetchPerspectiveApi,
  fetchPerspectiveOptionsApi,
  fetchPerspectivesApi,
  importPerspectivesApi,
  type PerspectiveParams,
  restorePerspectiveApi,
  updatePerspectiveApi,
} from "./api";
import { type TransferValue, toTransferFile } from "./perspective-import";

export function usePerspectivesQuery(
  params: ListParams<PerspectiveSortKey>,
  filters: PerspectiveFilters = {},
) {
  return useQuery({
    queryKey: perspectivesKeys.list(params, filters),
    queryFn: () => fetchPerspectivesApi(params, filters),
    placeholderData: keepPreviousData,
  });
}

/**
 * domainId を指定すると、そのドメインで使える診断観点（グローバルとそのドメイン固有）。
 * target を指定すると、同じ取得結果からその対象の診断観点だけを返す
 */
export function usePerspectiveOptionsQuery(domainId?: number, target?: PerspectiveTarget) {
  return useQuery({
    queryKey: perspectivesKeys.options(domainId),
    queryFn: () => fetchPerspectiveOptionsApi(domainId),
    select: target
      ? (options: PerspectiveOption[]) => options.filter((option) => option.target === target)
      : undefined,
  });
}

/**
 * そのドメインで使える診断観点（グローバルとそのドメイン固有）の分類。
 * 診断観点の表示順で最初に現れる順に並べ、分類の定義の順にする
 */
export function usePerspectiveCategoryOrder(domainId: number): string[] {
  const { data } = usePerspectiveOptionsQuery(domainId);
  return useMemo(
    () => [...new Set((data ?? []).map((perspective) => perspective.category))].filter(Boolean),
    [data],
  );
}

export function usePerspectiveQuery(id: number) {
  return useQuery({
    queryKey: perspectivesKeys.detail(id),
    queryFn: () => fetchPerspectiveApi(id),
    enabled: !Number.isNaN(id) && id > 0,
  });
}

export function useCreatePerspectiveMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: PerspectiveParams) => createPerspectiveApi(params),
    meta: {
      successMessage: "診断観点を作成しました",
      errorMessage: "診断観点の作成に失敗しました",
    },
    onSuccess: (created) => {
      // 取り直しを待たずに選べるよう、使えるスコープの選択肢へ先に加える（並びは取り直しで揃う）
      const option: PerspectiveOption = {
        id: created.id,
        label: created.title,
        category: created.category,
        target: created.target,
        appliesToMethods: created.appliesToMethods,
        attributeIds: created.attributeIds,
        domainId: created.domain?.id ?? null,
      };
      queryClient.setQueriesData<PerspectiveOption[]>(
        {
          queryKey: created.domain
            ? perspectivesKeys.options(created.domain.id)
            : perspectivesKeys.allOptions(),
        },
        (options) => options && [...options, option],
      );
      queryClient.invalidateQueries({ queryKey: perspectivesKeys.lists() });
      queryClient.setQueryData(perspectivesKeys.detail(created.id), created);
    },
  });
}

export function useUpdatePerspectiveMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, params }: { id: number; params: PerspectiveParams }) =>
      updatePerspectiveApi(id, params),
    meta: {
      successMessage: "診断観点を更新しました",
      errorMessage: "診断観点の更新に失敗しました",
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: perspectivesKeys.lists() });
      return writeSavedData(queryClient, perspectivesKeys.detail(updated.id), updated);
    },
  });
}

export function useDeletePerspectiveMutation({ leavesPage }: DeleteOptions = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => deletePerspectiveApi(id),
    meta: {
      successMessage: "診断観点を削除しました",
      errorMessage: "診断観点の削除に失敗しました",
    },
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: perspectivesKeys.lists() });
      removeDeletedQueries(queryClient, perspectivesKeys.detail(id), { leavesPage });
    },
  });
}

export function useRestorePerspectiveMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => restorePerspectiveApi(id),
    meta: {
      successMessage: "診断観点を復元しました",
      errorMessage: "診断観点の復元に失敗しました",
    },
    onSuccess: (restored) => {
      queryClient.invalidateQueries({ queryKey: perspectivesKeys.lists() });
      queryClient.setQueryData(perspectivesKeys.detail(restored.id), restored);
    },
  });
}

/** テンプレートとグローバルの診断観点を JSON ファイルとして保存させる */
export function useExportPerspectivesMutation() {
  return useMutation({
    mutationFn: exportPerspectivesApi,
    onSuccess: (blob) =>
      saveBlob(blob, `診断観点とテンプレート-${new Date().toLocaleDateString("sv-SE")}.json`),
    meta: { errorMessage: "診断観点とテンプレートのエクスポートに失敗しました" },
  });
}

/**
 * プレビューで選んだ行をインポートする。同じタイトルが既にあるものはサーバーが追加しない。
 * 結果の画面はテンプレートと診断観点を合わせた件数を出す
 */
export function useImportPerspectivesMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (values: TransferValue[]): Promise<ImportResult> => {
      const { templates, perspectives } = await importPerspectivesApi(toTransferFile(values));
      return {
        created: templates.created + perspectives.created,
        skipped: templates.skipped + perspectives.skipped,
      };
    },
    // 件数はインポートの結果の画面に出るので、成功の通知は出さない
    meta: { errorMessage: "診断観点とテンプレートのインポートに失敗しました" },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: perspectivesKeys.lists() });
      queryClient.invalidateQueries({ queryKey: templatesKeys.lists() });
    },
  });
}

/** 選んだ診断観点をまとめて削除する。成功の通知は、元に戻す操作を添えて画面側が出す */
export function useBulkDeletePerspectivesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeletePerspectivesApi(ids),
    meta: bulkDeleteMeta("診断観点"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: perspectivesKeys.all }),
  });
}

/** 削除済みの診断観点をまとめて復元する。purpose は通知の文を選ぶ（bulkRestoreMeta） */
export function useBulkRestorePerspectivesMutation(purpose: "undo" | "restore") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkRestorePerspectivesApi(ids),
    meta: bulkRestoreMeta("診断観点", purpose),
    onSettled: () => queryClient.invalidateQueries({ queryKey: perspectivesKeys.all }),
  });
}
