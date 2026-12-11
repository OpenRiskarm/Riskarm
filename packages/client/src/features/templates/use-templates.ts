import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { bulkDeleteMeta, bulkRestoreMeta } from "../../shared/api/bulk-undo";
import { type DeleteOptions, removeDeletedQueries } from "../../shared/api/query-client";
import { perspectivesKeys, templatesKeys, testItemsKeys } from "../../shared/api/query-keys";
import { writeSavedData } from "../../shared/api/write-saved-data";
import type { ListParams } from "../../shared/hooks/use-list-params";
import {
  bulkDeleteTemplatesApi,
  bulkRestoreTemplatesApi,
  type CreateTemplateParams,
  createTemplateApi,
  deleteTemplateApi,
  fetchTemplateApi,
  fetchTemplateCategoriesApi,
  fetchTemplateOptionsApi,
  fetchTemplatesApi,
  restoreTemplateApi,
  type UpdateTemplateParams,
  updateTemplateApi,
} from "./api";

export function useTemplatesQuery(params: ListParams, deleted?: "only") {
  return useQuery({
    queryKey: templatesKeys.list(params, deleted),
    queryFn: () => fetchTemplatesApi(params, { deleted }),
    placeholderData: keepPreviousData,
  });
}

export function useTemplateOptionsQuery() {
  return useQuery({ queryKey: templatesKeys.options(), queryFn: fetchTemplateOptionsApi });
}

export function useTemplateCategoriesQuery(deleted?: "only") {
  return useQuery({
    queryKey: templatesKeys.categories(deleted),
    queryFn: () => fetchTemplateCategoriesApi(deleted),
  });
}

export function useTemplateQuery(id: number) {
  return useQuery({
    queryKey: templatesKeys.detail(id),
    queryFn: () => fetchTemplateApi(id),
    enabled: !Number.isNaN(id) && id > 0,
  });
}

export function useCreateTemplateMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: CreateTemplateParams) => createTemplateApi(params),
    meta: {
      successMessage: "テンプレートを作成しました",
      errorMessage: "テンプレートの作成に失敗しました",
    },
    onSuccess: (newTemplate) => {
      queryClient.invalidateQueries({ queryKey: templatesKeys.lists() });
      queryClient.setQueryData(templatesKeys.detail(newTemplate.id), newTemplate);
    },
  });
}

export function useUpdateTemplateMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, params }: { id: number; params: UpdateTemplateParams }) =>
      updateTemplateApi(id, params),
    meta: {
      successMessage: "テンプレートを更新しました",
      errorMessage: "テンプレートの更新に失敗しました",
    },
    onSuccess: (updatedTemplate) => {
      queryClient.invalidateQueries({ queryKey: templatesKeys.lists() });
      return writeSavedData(queryClient, templatesKeys.detail(updatedTemplate.id), updatedTemplate);
    },
  });
}

export function useDeleteTemplateMutation({ leavesPage }: DeleteOptions = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => deleteTemplateApi(id),
    meta: {
      successMessage: "テンプレートを削除しました",
      errorMessage: "テンプレートの削除に失敗しました",
    },
    onSuccess: (_, id) => {
      invalidateTemplateReferences(queryClient);
      removeDeletedQueries(queryClient, templatesKeys.detail(id), { leavesPage });
    },
  });
}

export function useRestoreTemplateMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => restoreTemplateApi(id),
    meta: {
      successMessage: "テンプレートを復元しました",
      errorMessage: "テンプレートの復元に失敗しました",
    },
    onSuccess: (restored) => {
      invalidateTemplateReferences(queryClient);
      queryClient.setQueryData(templatesKeys.detail(restored.id), restored);
    },
  });
}

/**
 * テンプレートの削除・復元の後に、一覧・選択肢と、既定のテンプレートを示す診断観点・診断項目を取り直す
 * （削除済みのテンプレートは既定のテンプレートとして返らない）
 */
function invalidateTemplateReferences(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: templatesKeys.lists() });
  queryClient.invalidateQueries({ queryKey: perspectivesKeys.all });
  queryClient.invalidateQueries({ queryKey: testItemsKeys.details() });
}

/** 選んだテンプレートをまとめて削除する。成功の通知は、元に戻す操作を添えて画面側が出す */
export function useBulkDeleteTemplatesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeleteTemplatesApi(ids),
    meta: bulkDeleteMeta("テンプレート"),
    onSuccess: () => {
      invalidateTemplateReferences(queryClient);
      queryClient.invalidateQueries({ queryKey: templatesKeys.details() });
    },
  });
}

/** 削除済みのテンプレートをまとめて復元する。purpose は通知の文を選ぶ（bulkRestoreMeta） */
export function useBulkRestoreTemplatesMutation(purpose: "undo" | "restore") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkRestoreTemplatesApi(ids),
    meta: bulkRestoreMeta("テンプレート", purpose),
    onSettled: () => {
      invalidateTemplateReferences(queryClient);
      queryClient.invalidateQueries({ queryKey: templatesKeys.details() });
    },
  });
}
