import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { findingsKeys } from "../../shared/api/query-keys";
import type { ListParams } from "../../shared/hooks/use-list-params";
import {
  type ChangePasswordParams,
  type CreateUserParams,
  changePasswordApi,
  createUserApi,
  deleteUserApi,
  fetchUserApi,
  fetchUserOptionsApi,
  fetchUsersApi,
  type User,
  updateUserRoleApi,
} from "./api";

const usersKeys = {
  all: ["users"] as const,
  lists: () => [...usersKeys.all, "list"] as const,
  list: (params: ListParams) => [...usersKeys.lists(), params] as const,
  // ユーザーの追加・削除で選択肢も古くなるので、一覧と一緒に無効化されるよう lists の下に置く
  options: () => [...usersKeys.lists(), "options"] as const,
  details: () => [...usersKeys.all, "detail"] as const,
  detail: (id: number) => [...usersKeys.details(), id] as const,
};

export function useUsersQuery(params: ListParams) {
  return useQuery({
    queryKey: usersKeys.list(params),
    queryFn: () => fetchUsersApi(params),
    placeholderData: keepPreviousData,
  });
}

export function useUserOptionsQuery() {
  return useQuery({ queryKey: usersKeys.options(), queryFn: fetchUserOptionsApi });
}

export function useUserQuery(id: number) {
  return useQuery({
    queryKey: usersKeys.detail(id),
    queryFn: () => fetchUserApi(id),
    enabled: !Number.isNaN(id) && id > 0,
  });
}

export function useCreateUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateUserParams) => createUserApi(data),
    meta: {
      successMessage: (_user: unknown, data: CreateUserParams) =>
        `ユーザー「${data.username}」を追加しました`,
      errorMessage: "ユーザーの追加に失敗しました",
      // 名前の重複は追加の画面がユーザー名の欄に表示する
      handledErrorStatuses: [409],
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: usersKeys.lists() });
    },
  });
}

interface DeleteUserTarget {
  id: number;
  username: string;
}

export function useDeleteUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id }: DeleteUserTarget) => deleteUserApi(id),
    meta: {
      successMessage: (_result: unknown, { username }: DeleteUserTarget) =>
        `ユーザー「${username}」を削除しました`,
      errorMessage: "ユーザーの削除に失敗しました",
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: usersKeys.lists() });
      queryClient.removeQueries({ queryKey: usersKeys.detail(id) });
      queryClient.removeQueries({ queryKey: findingsKeys.userLists(id) });
    },
  });
}

export function useUpdateUserRoleMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (user: User) => updateUserRoleApi(user.id, { isAdmin: !user.isAdmin }),
    meta: {
      successMessage: (_result: unknown, user: User) =>
        user.isAdmin
          ? `ユーザー「${user.username}」を管理者から外しました`
          : `ユーザー「${user.username}」を管理者にしました`,
      errorMessage: "管理者権限の変更に失敗しました",
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: usersKeys.lists() });
      queryClient.invalidateQueries({ queryKey: usersKeys.detail(id) });
    },
  });
}

export function useChangePasswordMutation(id: number) {
  return useMutation({
    mutationFn: (data: ChangePasswordParams) => changePasswordApi(id, data),
    meta: {
      // 変更の結果は変更の画面の保存の行に示す
      errorMessage: "パスワードの変更に失敗しました",
      // 現在のパスワードの誤りは変更画面がその欄に表示する
      handledErrorStatuses: [403],
    },
  });
}
