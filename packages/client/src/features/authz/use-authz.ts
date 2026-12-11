import {
  AUTHZ_FINDING_TEMPLATE_TITLE,
  type AuthzMatrixPageResponse,
  authzCellKey,
  type DomainRoleResponse,
} from "@riskarm/shared";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  authzKeys,
  endpointsKeys,
  flowsKeys,
  invalidateEndpointOptions,
  templatesKeys,
} from "../../shared/api/query-keys";
import {
  pendingInScope,
  refetchAfterLastInScope,
  reserveScopeRefetch,
} from "../../shared/api/scope-refetch";
import { writeSavedData } from "../../shared/api/write-saved-data";
import type { ComboboxOption } from "../../shared/components/combobox-field";
import { fetchTemplatesApi } from "../templates/api";
import {
  type AuthzCell,
  type AuthzCellKey,
  type AuthzCellPatch,
  createRoleApi,
  deleteRoleApi,
  fetchAuthzMatrixApi,
  fetchDeletedRolesApi,
  fetchRolesApi,
  renameRoleApi,
  reorderRolesApi,
  restoreRoleApi,
  splitEndpointApi,
  upsertAuthzCellApi,
} from "./api";

export function useAuthzMatrixQuery(domainId: number) {
  return useQuery({
    queryKey: authzKeys.matrix(domainId),
    queryFn: () => fetchAuthzMatrixApi(domainId),
  });
}

export function useRolesQuery(domainId: number) {
  return useQuery({
    queryKey: authzKeys.roles(domainId),
    queryFn: () => fetchRolesApi(domainId),
  });
}

/** 保存済みの値（Finding の発生箇所など）。role が null の値は指定なし */
type SavedRoleRef = { role: { id: number; name: string } | null };

const NO_SAVED_ROLES: readonly SavedRoleRef[] = [];

/**
 * ロール（認可マトリクスの列）の選択欄の選択肢。有効なロールに、保存済みの値が指す削除済みのものを加える。
 * 取得が終わるまでは、保存済みのロールが削除済みかどうか分からないので名前だけを出す
 */
export function useRoleChoiceOptions(
  domainId: number,
  saved: readonly SavedRoleRef[] = NO_SAVED_ROLES,
) {
  const rolesQuery = useRolesQuery(domainId);
  const options = useMemo<ComboboxOption[]>(() => {
    const active = (rolesQuery.data ?? []).map((role) => ({
      value: String(role.id),
      label: role.name,
    }));
    const activeIds = new Set(active.map((option) => option.value));
    const removed = saved.flatMap(({ role }) =>
      role && !activeIds.has(String(role.id))
        ? [
            {
              value: String(role.id),
              label: rolesQuery.data ? `${role.name}（削除済み）` : role.name,
            },
          ]
        : [],
    );
    return [...active, ...new Map(removed.map((option) => [option.value, option])).values()];
  }, [rolesQuery.data, saved]);
  const values = new Set(options.map((option) => option.value));
  const isMissing = (value: string | undefined) =>
    rolesQuery.isSuccess && Boolean(value) && !values.has(value ?? "");
  return { rolesQuery, options, isMissing };
}

/** 選択欄の値が選択肢に無い（isMissing）ときに欄の下に出す */
export const MISSING_ROLE = "削除されたロールです。選び直してください";

/**
 * ロールの無いドメインでは、ロールを選ぶ欄を出さない。
 * 選択肢に無いロールを指す値（下書きの復元など）があれば、選び直せるよう出す
 */
export const showRoleField = (options: readonly ComboboxOption[], hasRoleValue: boolean) =>
  options.length > 0 || hasRoleValue;

export function useDeletedRolesQuery(domainId: number, enabled: boolean) {
  return useQuery({
    queryKey: authzKeys.deletedRoles(domainId),
    queryFn: () => fetchDeletedRolesApi(domainId),
    enabled,
  });
}

const AUTHZ_TEMPLATE_SEARCH = {
  page: 1,
  pageSize: 25,
  sort: "title",
  order: "asc",
  q: AUTHZ_FINDING_TEMPLATE_TITLE,
} as const;

/**
 * 認可不備の Finding に使うテンプレートの id。タイトルが一致する検出用のテンプレートを探し、
 * 改名や削除で見つからなければ null（作成画面でテンプレートを選ぶ）
 */
export function useAuthzTemplateIdQuery(enabled: boolean) {
  return useQuery({
    // テンプレートの変更で一覧と一緒に無効化されるよう、一覧のキーを使う
    queryKey: templatesKeys.list(AUTHZ_TEMPLATE_SEARCH),
    queryFn: () => fetchTemplatesApi(AUTHZ_TEMPLATE_SEARCH),
    select: (page) =>
      page.items.find((item) => item.title === AUTHZ_FINDING_TEMPLATE_TITLE && !item.notFound)
        ?.id ?? null,
    enabled,
  });
}

/** 行の無いセルは期待未設定・未確認・メモなし */
export const emptyCell = ({ endpointId, roleId, target }: AuthzCellKey): AuthzCell => ({
  endpointId,
  roleId,
  target,
  expected: null,
  actual: "UNVERIFIED",
  note: "",
});

const sameCell = (a: AuthzCellKey, b: AuthzCellKey) => authzCellKey(a) === authzCellKey(b);

function updateMatrix(
  queryClient: QueryClient,
  domainId: number,
  update: (data: AuthzMatrixPageResponse) => AuthzMatrixPageResponse,
): void {
  queryClient.setQueryData<AuthzMatrixPageResponse>(
    authzKeys.matrix(domainId),
    (data) => data && update(data),
  );
}

/** 表の該当セルに、指定した値だけを書く。行が無ければ追加する（取り直さない） */
function writeCell(
  queryClient: QueryClient,
  domainId: number,
  key: AuthzCellKey,
  values: AuthzCellPatch,
): void {
  updateMatrix(queryClient, domainId, (data) => {
    const exists = data.cells.some((cell) => sameCell(cell, key));
    return {
      ...data,
      cells: exists
        ? data.cells.map((cell) => (sameCell(cell, key) ? { ...cell, ...values } : cell))
        : [...data.cells, { ...emptyCell(key), ...values }],
    };
  });
}

/** 取得中の応答が反映前の値で表を上書きしないよう取り消し、scope の最後に取り直す */
async function cancelMatrixFetch(queryClient: QueryClient, domainId: number, scopeId: string) {
  if (queryClient.isFetching({ queryKey: authzKeys.matrix(domainId) }) > 0) {
    reserveScopeRefetch(queryClient, scopeId);
  }
  await queryClient.cancelQueries({ queryKey: authzKeys.matrix(domainId) });
}

/** scope の最後の更新が終わったとき、予約していれば表を1回取り直す */
const refetchMatrixIfLast = (queryClient: QueryClient, domainId: number, scopeId: string) =>
  refetchAfterLastInScope(queryClient, scopeId, () =>
    queryClient.invalidateQueries({ queryKey: authzKeys.matrix(domainId) }),
  );

interface UpsertVariables {
  key: AuthzCellKey;
  patch: AuthzCellPatch;
}

/**
 * セルの更新。送る前に表へ反映する（invalidate しない）。
 * 同じドメインの更新は scope で1件ずつ送り、同じセルの後の更新が残っている間は応答で上書きしない。
 * 失敗したらそのセルを送る前の値に戻し、残りの更新がすべて終わってから表を1回取り直す。
 * 更新の開始時に表の取得（失敗後の取り直しなど）を取り消したときも、同じく最後に取り直す。
 */
export function useUpsertAuthzCellMutation(domainId: number) {
  const queryClient = useQueryClient();
  const scopeId = `authz:${domainId}`;
  const mutationKey = [...authzKeys.matrix(domainId), "cell"];
  // 呼ばれている mutation 自身も、コールバックの間は pending として数えられる。
  // 同じ scope の分割の変更は variables の形が違うので、mutationKey でセルの更新だけを数える
  const pendingCount = (key: AuthzCellKey) =>
    queryClient.isMutating({
      mutationKey,
      exact: true,
      predicate: (mutation) => {
        const variables = mutation.state.variables as UpsertVariables | undefined;
        return variables !== undefined && sameCell(variables.key, key);
      },
    });

  return useMutation({
    mutationKey,
    mutationFn: ({ key, patch }: UpsertVariables) => upsertAuthzCellApi(key, patch),
    scope: { id: scopeId },
    meta: { errorMessage: "認可マトリクスの更新に失敗しました" },
    onMutate: async ({ key, patch }) => {
      await cancelMatrixFetch(queryClient, domainId, scopeId);
      const previous = queryClient
        .getQueryData<AuthzMatrixPageResponse>(authzKeys.matrix(domainId))
        ?.cells.find((cell) => sameCell(cell, key));
      writeCell(queryClient, domainId, key, patch);
      return { previous: previous ?? emptyCell(key) };
    },
    onSuccess: ({ expected, actual, note }, { key }) => {
      if (pendingCount(key) > 1) return;
      writeCell(queryClient, domainId, key, { expected, actual, note });
    },
    onError: (_error, { key }, context) => {
      reserveScopeRefetch(queryClient, scopeId);
      if (pendingCount(key) > 1 || !context) return;
      writeCell(queryClient, domainId, key, context.previous);
    },
    // 同じセルの失敗が続いたときなど、戻した値が保存済みの値と異なることがあるので揃える
    onSettled: () => refetchMatrixIfLast(queryClient, domainId, scopeId),
  });
}

/**
 * 自分のデータと他の利用者のデータの行に分ける、または分割を解除する。送る前に表へ反映し、
 * セルの更新と同じ scope で送る。失敗したら元に戻し、残りの更新が終わってから表を取り直す。
 * 発生箇所のロールの選択肢は分割の有無で変わるので、エンドポイントの選択肢を取り直させる
 */
export function useSplitEndpointMutation(domainId: number) {
  const queryClient = useQueryClient();
  const scopeId = `authz:${domainId}`;
  const writeSplit = (endpointId: number, split: boolean) =>
    updateMatrix(queryClient, domainId, (data) => {
      const others = data.splitEndpointIds.filter((id) => id !== endpointId);
      return { ...data, splitEndpointIds: split ? [...others, endpointId] : others };
    });

  return useMutation({
    mutationFn: ({ endpointId, split }: { endpointId: number; split: boolean }) =>
      splitEndpointApi(endpointId, split),
    scope: { id: scopeId },
    meta: { errorMessage: "行の分割の変更に失敗しました" },
    onMutate: async ({ endpointId, split }) => {
      await cancelMatrixFetch(queryClient, domainId, scopeId);
      writeSplit(endpointId, split);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: endpointsKeys.options(domainId) }),
    onError: (_error, { endpointId, split }) => {
      reserveScopeRefetch(queryClient, scopeId);
      writeSplit(endpointId, !split);
    },
    onSettled: () => refetchMatrixIfLast(queryClient, domainId, scopeId),
  });
}

/**
 * ロールの変更を表に反映する（変更より前に始まった表の取得の応答で上書きしない）。
 * 発生箇所のロールの選択肢は表と別に持つので、取り直させる
 */
const applyRoleChange = (
  queryClient: QueryClient,
  domainId: number,
  update: (data: AuthzMatrixPageResponse) => AuthzMatrixPageResponse,
) => {
  queryClient.invalidateQueries({ queryKey: authzKeys.roles(domainId) });
  // 遷移フローのステップは、ロールの名前と削除済みかどうかを表示する
  queryClient.invalidateQueries({ queryKey: flowsKeys.details() });
  return writeSavedData<AuthzMatrixPageResponse>(
    queryClient,
    authzKeys.matrix(domainId),
    (data) => data && update(data),
  );
};

const roleSummary = ({ id, name, sortOrder }: DomainRoleResponse) => ({ id, name, sortOrder });

/** 表を取り直さずに、作成したロールを末尾の列に加える */
export function useCreateRoleMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => createRoleApi(domainId, name),
    meta: {
      errorMessage: "ロールの追加に失敗しました",
      // 名前の重複は入力欄に表示する
      handledErrorStatuses: [409],
    },
    onSuccess: (created) =>
      applyRoleChange(queryClient, domainId, (data) => ({
        ...data,
        roles: [...data.roles, roleSummary(created)],
      })),
  });
}

export function useRenameRoleMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => renameRoleApi(id, name),
    meta: { errorMessage: "ロール名の変更に失敗しました", handledErrorStatuses: [409] },
    onSuccess: (renamed) =>
      applyRoleChange(queryClient, domainId, (data) => ({
        ...data,
        roles: data.roles.map((role) => (role.id === renamed.id ? roleSummary(renamed) : role)),
      })),
  });
}

/** 削除したロールの列とセルを表から除き、削除済みの一覧を取り直す */
export function useDeleteRoleMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (role: { id: number; name: string }) => deleteRoleApi(role.id),
    meta: {
      successMessage: (_deleted: DomainRoleResponse, role: { name: string }) =>
        `ロール「${role.name}」を削除しました`,
      errorMessage: "ロールの削除に失敗しました",
    },
    onSuccess: (deleted) => {
      queryClient.invalidateQueries({ queryKey: authzKeys.deletedRoles(domainId) });
      return applyRoleChange(queryClient, domainId, (data) => ({
        ...data,
        roles: data.roles.filter((role) => role.id !== deleted.id),
        cells: data.cells.filter((cell) => cell.roleId !== deleted.id),
      }));
    },
  });
}

/** 復元したロールのセルは表に無いので、表ごと取り直す */
export function useRestoreRoleMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => restoreRoleApi(id),
    meta: {
      successMessage: (restored: DomainRoleResponse) => `ロール「${restored.name}」を復元しました`,
      errorMessage: "ロールの復元に失敗しました",
    },
    // 他の利用者のデータの紐づけがあれば、サーバーがエンドポイントを分割し直す
    onSuccess: () => {
      invalidateEndpointOptions(queryClient);
      queryClient.invalidateQueries({ queryKey: flowsKeys.details() });
      return queryClient.invalidateQueries({ queryKey: authzKeys.domain(domainId) });
    },
  });
}

/**
 * 並べ替えは送る前に列の順を変え、成功したら応答の順にする。失敗したら（他の人がロールを
 * 追加・削除していて一覧が異なるときも含む）、残りの並べ替えが終わってから表を取り直す
 */
export function useReorderRolesMutation(domainId: number) {
  const queryClient = useQueryClient();
  const scopeId = `authz-roles:${domainId}`;
  return useMutation({
    mutationFn: (roleIds: number[]) => reorderRolesApi(domainId, roleIds),
    scope: { id: scopeId },
    meta: { errorMessage: "ロールの並べ替えに失敗しました" },
    onMutate: async (roleIds) => {
      await cancelMatrixFetch(queryClient, domainId, scopeId);
      updateMatrix(queryClient, domainId, (data) => {
        const byId = new Map(data.roles.map((role) => [role.id, role]));
        return {
          ...data,
          roles: roleIds.flatMap((id, sortOrder) => {
            const role = byId.get(id);
            return role ? [{ ...role, sortOrder }] : [];
          }),
        };
      });
    },
    onSuccess: (roles) => {
      // 後の並べ替えが残っていれば、その結果で揃える
      if (pendingInScope(queryClient, scopeId) > 1) return;
      // 応答からは順序だけを使い、並行して作成・改名した結果を消さない（応答に無いロールは末尾に残す）
      const orderOf = new Map(roles.map((role) => [role.id, role.sortOrder]));
      updateMatrix(queryClient, domainId, (data) => ({
        ...data,
        roles: data.roles
          .map((role, index) => ({
            ...role,
            sortOrder: orderOf.get(role.id) ?? roles.length + index,
          }))
          .sort((a, b) => a.sortOrder - b.sortOrder),
      }));
    },
    onError: () => reserveScopeRefetch(queryClient, scopeId),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: authzKeys.roles(domainId) });
      return refetchMatrixIfLast(queryClient, domainId, scopeId);
    },
  });
}
