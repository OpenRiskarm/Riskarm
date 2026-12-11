import type { AttributeInput, AttributeResponse } from "@riskarm/shared";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { bulkDeleteMeta } from "../../shared/api/bulk-undo";
import { domainsKeys, perspectivesKeys, templatesKeys } from "../../shared/api/query-keys";
import { missingOptionLabel } from "../../shared/components/data-table";
import {
  bulkDeleteAttributesApi,
  createAttributeApi,
  deleteAttributeApi,
  fetchAttributesApi,
  fetchAttributeUsageApi,
  updateAttributeApi,
} from "./api";

const attributesKeys = {
  all: ["attributes"] as const,
  usage: ["attributes", "usage"] as const,
};

/**
 * 属性の一覧だけを取り直す。使用数（attributesKeys.usage）は 3 つの表の全行を読むので取り直さない。
 * 追加した属性の使用数は 0、削除した属性は行が消えるので、画面を開いたときの値で足りる
 */
const invalidateAttributeList = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: attributesKeys.all, exact: true });

export function useAttributesQuery() {
  return useQuery({ queryKey: attributesKeys.all, queryFn: fetchAttributesApi });
}

/** 属性は行ごと削除するので、読み込んだ一覧に無い id は削除された属性 */
export const DELETED_ATTRIBUTE_LABEL = "削除された属性";

/** 属性の id から名前を引く。読み込み中・取得の失敗は missingOptionLabel の名前 */
export function useAttributeNames() {
  const { data, isError } = useAttributesQuery();
  return useMemo(() => {
    const names = new Map((data ?? []).map((attribute) => [attribute.id, attribute.name]));
    const missing = data ? DELETED_ATTRIBUTE_LABEL : missingOptionLabel("属性", { data, isError });
    return (id: number) => names.get(id) ?? missing;
  }, [data, isError]);
}

/** 属性の管理画面の使用数。3 つの表の全行を読むので、管理画面だけで使う */
export function useAttributeUsageQuery() {
  return useQuery({ queryKey: attributesKeys.usage, queryFn: fetchAttributeUsageApi });
}

/** 一覧の属性の検索欄（DataTable の kind: "select"）に渡す選択肢 */
export function useAttributeFilterOptions() {
  const { data, isError } = useAttributesQuery();
  return useMemo(
    () => ({
      options: (data ?? []).map((attribute) => ({
        value: String(attribute.id),
        label: attribute.name,
      })),
      missingLabel: missingOptionLabel("属性", { data, isError }),
    }),
    [data, isError],
  );
}

export function useCreateAttributeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AttributeInput) => createAttributeApi(input),
    meta: {
      successMessage: (created: AttributeResponse) => `属性「${created.name}」を追加しました`,
      errorMessage: "属性の追加に失敗しました",
      // 名前の重複は画面側で入力欄に表示する
      handledErrorStatuses: [409],
    },
    onSuccess: () => invalidateAttributeList(queryClient),
  });
}

export function useUpdateAttributeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: AttributeInput }) =>
      updateAttributeApi(id, input),
    // 変更した名前は表にそのまま出るので、成功は通知しない
    meta: {
      errorMessage: "属性の名前の変更に失敗しました",
      handledErrorStatuses: [409],
    },
    onSuccess: () => invalidateAttributeList(queryClient),
  });
}

export function useDeleteAttributeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (attribute: AttributeResponse) => deleteAttributeApi(attribute.id),
    meta: {
      successMessage: (_result: unknown, attribute: AttributeResponse) =>
        `属性「${attribute.name}」を削除しました`,
      errorMessage: "属性の削除に失敗しました",
    },
    onSuccess: () => {
      invalidateAttributeList(queryClient);
      // サーバーは診断観点・テンプレート・ドメインからも id を外す
      for (const queryKey of [perspectivesKeys.all, templatesKeys.all, domainsKeys.all]) {
        queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}

/** 選んだ属性をまとめて削除する。成功の通知は画面側が出す */
export function useBulkDeleteAttributesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeleteAttributesApi(ids),
    meta: bulkDeleteMeta("属性"),
    onSuccess: () => {
      invalidateAttributeList(queryClient);
      // サーバーは診断観点・テンプレート・ドメインからも id を外す
      for (const queryKey of [perspectivesKeys.all, templatesKeys.all, domainsKeys.all]) {
        queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}
