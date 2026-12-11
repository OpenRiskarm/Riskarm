import type { ApiTokenResponse, CreateApiTokenInput } from "@riskarm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ApiTokenOwner, createApiTokenApi, deleteApiTokenApi, fetchApiTokensApi } from "./api";

const apiTokensKeys = {
  all: ["api-tokens"] as const,
  owner: (owner: ApiTokenOwner) => [...apiTokensKeys.all, owner] as const,
};

export function useApiTokensQuery(owner: ApiTokenOwner) {
  return useQuery({
    queryKey: apiTokensKeys.owner(owner),
    queryFn: () => fetchApiTokensApi(owner),
  });
}

export function useCreateApiTokenMutation(owner: ApiTokenOwner) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateApiTokenInput) => createApiTokenApi(owner, data),
    // 応答に平文のトークンを含むので、MutationCache に残さない
    gcTime: 0,
    meta: { errorMessage: "APIトークンの作成に失敗しました" },
    onSuccess: () => {
      // 管理者の自分のトークンは self と自分の ID の両方の一覧に載るので、まとめて取り直す
      queryClient.invalidateQueries({ queryKey: apiTokensKeys.all });
    },
  });
}

export function useDeleteApiTokenMutation(owner: ApiTokenOwner) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: ApiTokenResponse) => deleteApiTokenApi(owner, token.id),
    meta: {
      successMessage: (_result: unknown, token: ApiTokenResponse) =>
        `APIトークン「${token.name}」を削除しました`,
      errorMessage: "APIトークンの削除に失敗しました",
    },
    onSuccess: (_result, token) => {
      // 取り直しを待たずに行を消し、同じトークンをもう一度削除できないようにする
      queryClient.setQueryData<ApiTokenResponse[]>(apiTokensKeys.owner(owner), (tokens) =>
        tokens?.filter((item) => item.id !== token.id),
      );
      queryClient.invalidateQueries({ queryKey: apiTokensKeys.all });
    },
  });
}
