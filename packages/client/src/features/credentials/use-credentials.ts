import type { CredentialInput } from "@riskarm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bulkDeleteMeta } from "../../shared/api/bulk-undo";
import {
  bulkDeleteCredentialsApi,
  createCredentialApi,
  deleteCredentialApi,
  fetchCredentialsApi,
  updateCredentialApi,
} from "./api";

// ロールの変更はタブを開いたときの取り直しで反映する（認可のタブと同時には開かない）
const credentialsKey = (domainId: number) => ["credentials", domainId] as const;

export function useCredentialsQuery(domainId: number) {
  return useQuery({
    queryKey: credentialsKey(domainId),
    queryFn: () => fetchCredentialsApi(domainId),
  });
}

function useInvalidateCredentials(domainId: number) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: credentialsKey(domainId) });
}

export function useCreateCredentialMutation(domainId: number) {
  return useMutation({
    mutationFn: (params: CredentialInput) => createCredentialApi(domainId, params),
    meta: {
      successMessage: "アカウントを追加しました",
      errorMessage: "アカウントの追加に失敗しました",
    },
    onSuccess: useInvalidateCredentials(domainId),
  });
}

export function useUpdateCredentialMutation(domainId: number) {
  return useMutation({
    mutationFn: ({ id, params }: { id: number; params: CredentialInput }) =>
      updateCredentialApi(id, params),
    // 保存の結果はフォームの下端に出す（useSaveResultStatus）
    meta: { errorMessage: "アカウントの更新に失敗しました" },
    onSuccess: useInvalidateCredentials(domainId),
  });
}

export function useDeleteCredentialMutation(domainId: number) {
  return useMutation({
    mutationFn: (id: number) => deleteCredentialApi(id),
    meta: {
      successMessage: "アカウントを削除しました",
      errorMessage: "アカウントの削除に失敗しました",
    },
    onSuccess: useInvalidateCredentials(domainId),
  });
}

/** 選んだアカウントをまとめて削除する。成功の通知は画面側が出す */
export function useBulkDeleteCredentialsMutation(domainId: number) {
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeleteCredentialsApi(ids),
    meta: bulkDeleteMeta("アカウント"),
    onSuccess: useInvalidateCredentials(domainId),
  });
}
