import {
  keepPreviousData,
  type QueryClient,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { bulkRestoreMeta, groupIdsByPrevious, sendUndoRequests } from "../../shared/api/bulk-undo";
import type { FindingFilter, UserFindingRole } from "../../shared/api/list-filters";
import {
  type DeleteOptions,
  type MutationFeedback,
  removeDeletedQueries,
} from "../../shared/api/query-client";
import {
  findingsKeys,
  invalidateFindingLists,
  refreshFindingOptions,
} from "../../shared/api/query-keys";
import { writeSavedData } from "../../shared/api/write-saved-data";
import { createBulkUndoToast } from "../../shared/components/bulk-undo-toast";
import type { ListParams } from "../../shared/hooks/use-list-params";
import {
  type AssignFindingParams,
  type AssignReviewerParams,
  assignFindingApi,
  assignReviewerApi,
  type BulkAssignFindingsInput,
  type BulkAssignReviewerInput,
  bulkAssignFindingsApi,
  bulkAssignReviewerApi,
  bulkDeleteFindingsApi,
  bulkRestoreFindingsApi,
  type CreateFindingParams,
  createFindingApi,
  deleteFindingApi,
  type Finding,
  fetchDomainFindingsApi,
  fetchFindingApi,
  fetchFindingsApi,
  fetchUserFindingsApi,
  type ProgressFindingParams,
  progressFindingApi,
  restoreFindingApi,
  type UpdateFindingParams,
  updateFindingApi,
} from "./api";
import { rejectedTestItemIds } from "./finding-links";

export function useFindingsQuery(params: ListParams, filter: FindingFilter = {}) {
  return useQuery({
    queryKey: findingsKeys.list(params, filter),
    queryFn: () => fetchFindingsApi(params, filter),
    placeholderData: keepPreviousData,
  });
}

export function useUserFindingsQuery(userId: number, role: UserFindingRole, params: ListParams) {
  return useQuery({
    queryKey: findingsKeys.userList(userId, role, params),
    queryFn: () => fetchUserFindingsApi(userId, role, params),
    placeholderData: keepPreviousData,
    enabled: !Number.isNaN(userId) && userId > 0,
  });
}

export function useDomainFindingsQuery(domainId: number, params: ListParams) {
  return useQuery({
    queryKey: findingsKeys.domainList(domainId, params),
    queryFn: () => fetchDomainFindingsApi(domainId, params),
    placeholderData: keepPreviousData,
    enabled: !Number.isNaN(domainId) && domainId > 0,
  });
}

export function useFindingQuery(id: number) {
  return useQuery({
    queryKey: findingsKeys.detail(id),
    queryFn: () => fetchFindingApi(id),
    enabled: !Number.isNaN(id) && id > 0,
  });
}

/** 紐づけられない診断項目（400）は、フォームとダイアログがその項目を示す */
const isRejectedTestItems = (error: unknown) => rejectedTestItemIds(error) !== undefined;

export function useCreateFindingMutation(domainId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateFindingParams) => createFindingApi(domainId, data),
    meta: {
      successMessage: "Findingを作成しました",
      errorMessage: "Findingの作成に失敗しました",
      isHandledError: isRejectedTestItems,
    },
    onSuccess: () => {
      invalidateFindingLists(queryClient);
      refreshFindingOptions(queryClient);
    },
  });
}

export function useUpdateFindingMutation(id: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: UpdateFindingParams) => updateFindingApi(id, data),
    meta: {
      successMessage: "Findingを更新しました",
      errorMessage: "Findingの更新に失敗しました",
      // 競合は編集画面が入力を残したまま案内する
      handledErrorStatuses: [409],
      isHandledError: isRejectedTestItems,
    },
    onSuccess: (updatedFinding: Finding) => {
      invalidateFindingLists(queryClient);
      refreshFindingOptions(queryClient);
      queryClient.invalidateQueries({ queryKey: findingsKeys.detail(id) });
      queryClient.setQueryData(findingsKeys.detail(id), (old?: Finding) => {
        if (!old) return updatedFinding;
        return {
          ...old,
          ...updatedFinding,
          assignedUser: updatedFinding.assignedUser ?? old.assignedUser,
          reviewerUser: updatedFinding.reviewerUser ?? old.reviewerUser,
        };
      });
    },
  });
}

function syncFindingCache(queryClient: QueryClient, id: number, updatedFinding: Finding) {
  invalidateFindingLists(queryClient);
  return writeSavedData(queryClient, findingsKeys.detail(id), updatedFinding);
}

/**
 * 詳細画面などから進捗・担当を変える mutation。失敗は競合（409）であることが多いので、
 * 最新の状態を取り直して画面の表示を戻す。bulkField は一括操作で変えられる欄（findingBulkToast）
 */
function useFindingDetailMutation<TParams>(
  id: number,
  mutationFn: (id: number, params: TParams) => Promise<Finding>,
  meta: MutationFeedback,
  bulkField?: BulkAssignmentRole,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: TParams) => mutationFn(id, params),
    meta,
    onMutate: () => {
      if (bulkField) findingBulkToast.dismissForRowChange(id, [bulkField]);
    },
    onSuccess: (updatedFinding: Finding) => syncFindingCache(queryClient, id, updatedFinding),
    onError: () => queryClient.invalidateQueries({ queryKey: findingsKeys.detail(id) }),
  });
}

/** conflictHandled なら競合（409）は画面側が示す（編集画面のフォームの注意欄など） */
export function useProgressFindingMutation(id: number, { conflictHandled = false } = {}) {
  return useFindingDetailMutation<ProgressFindingParams>(id, progressFindingApi, {
    successMessage: "進捗を更新しました",
    errorMessage: "進捗の更新に失敗しました",
    ...(conflictHandled && { handledErrorStatuses: [409] }),
  });
}

/** 詳細画面とパネルで、診断項目・認可のセルの紐づけ（発生箇所と診断項目）を保存する */
export function useUpdateFindingLinksMutation(id: number) {
  return useFindingDetailMutation<UpdateFindingParams>(id, updateFindingApi, {
    successMessage: "紐づけを更新しました",
    errorMessage: "紐づけの更新に失敗しました",
    isHandledError: isRejectedTestItems,
  });
}

/**
 * 担当者・レビュアーは選んだ時点で保存し、成功は欄の横に示すので通知しない。
 * conflictHandled なら競合（409）も画面側が示す（編集画面のフォームの注意欄など）
 */
const assignMeta = (errorMessage: string, conflictHandled: boolean): MutationFeedback => ({
  errorMessage,
  ...(conflictHandled && { handledErrorStatuses: [409] }),
});

export function useAssignFindingMutation(id: number, { conflictHandled = false } = {}) {
  return useFindingDetailMutation<AssignFindingParams>(
    id,
    assignFindingApi,
    assignMeta("担当者の変更に失敗しました", conflictHandled),
    "assignee",
  );
}

export function useAssignReviewerMutation(id: number, { conflictHandled = false } = {}) {
  return useFindingDetailMutation<AssignReviewerParams>(
    id,
    assignReviewerApi,
    assignMeta("レビュアーの変更に失敗しました", conflictHandled),
    "reviewer",
  );
}

const deleteFindingMutationKey = [...findingsKeys.all, "delete"] as const;

export function useDeleteFindingMutation({ leavesPage }: DeleteOptions = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: deleteFindingMutationKey,
    mutationFn: (id: number) => deleteFindingApi(id),
    meta: { successMessage: "Findingを削除しました", errorMessage: "Findingの削除に失敗しました" },
    onSuccess: (_data, id) => {
      invalidateFindingLists(queryClient);
      refreshFindingOptions(queryClient);
      removeDeletedQueries(queryClient, findingsKeys.detail(id), { leavesPage });
    },
  });
}

/** 削除ボタンは別コンポーネントにあるので、その Finding を削除中かどうかは mutation の状態から見る */
export function useIsDeletingFinding(id: number): boolean {
  return (
    useIsMutating({
      mutationKey: deleteFindingMutationKey,
      predicate: (mutation) => mutation.state.variables === id,
    }) > 0
  );
}

export function useRestoreFindingMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => restoreFindingApi(id),
    meta: {
      successMessage: "Findingを復元しました",
      errorMessage: "Findingの復元に失敗しました",
    },
    onSuccess: (updatedFinding: Finding) => {
      refreshFindingOptions(queryClient);
      return syncFindingCache(queryClient, updatedFinding.id, updatedFinding);
    },
  });
}

/** 一括操作の後に、一覧と、変わった Finding の詳細を取り直す */
function invalidateBulkChanged(queryClient: QueryClient, findingIds: readonly number[]) {
  invalidateFindingLists(queryClient);
  for (const id of findingIds) {
    queryClient.invalidateQueries({ queryKey: findingsKeys.detail(id) });
  }
}

/** 選んだ Finding をまとめて削除する。成功の通知は元に戻す操作を添えて画面側が出す */
export function useBulkDeleteFindingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (findingIds: readonly number[]) => bulkDeleteFindingsApi(findingIds),
    meta: { errorMessage: "Findingの一括削除に失敗しました" },
    onSuccess: ({ deletedIds }) => {
      invalidateBulkChanged(queryClient, deletedIds);
      refreshFindingOptions(queryClient);
    },
  });
}

/** 削除済みの Finding をまとめて復元する。purpose は通知の文を選ぶ（bulkRestoreMeta） */
export function useBulkRestoreFindingsMutation(purpose: "undo" | "restore") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (findingIds: readonly number[]) => bulkRestoreFindingsApi(findingIds),
    meta: bulkRestoreMeta("Finding", purpose),
    onSettled: (_data, _error, findingIds) => {
      invalidateBulkChanged(queryClient, findingIds);
      refreshFindingOptions(queryClient);
    },
  });
}

export type BulkAssignmentRole = "assignee" | "reviewer";

/** 一括操作（削除・担当者・レビュアー）の結果と「元に戻す」を出すトースト */
export const findingBulkToast = createBulkUndoToast<BulkAssignmentRole>("findings-bulk");

type BulkAssignmentParams = { findingIds: number[]; userId: number | null };

const bulkAssignmentApi = (
  role: BulkAssignmentRole,
  { findingIds, userId }: BulkAssignmentParams,
) =>
  role === "assignee"
    ? bulkAssignFindingsApi({
        findingIds,
        assignedUserId: userId,
      } satisfies BulkAssignFindingsInput)
    : bulkAssignReviewerApi({
        findingIds,
        reviewerUserId: userId,
      } satisfies BulkAssignReviewerInput);

/** 選んだ Finding の担当者かレビュアーをまとめて変える。成功の通知は元に戻す操作を添えて画面側が出す */
export function useBulkAssignmentMutation(role: BulkAssignmentRole) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: BulkAssignmentParams) => bulkAssignmentApi(role, params),
    meta: {
      errorMessage:
        role === "assignee"
          ? "担当者の一括変更に失敗しました"
          : "レビュアーの一括変更に失敗しました",
    },
    onSuccess: ({ changes }) =>
      invalidateBulkChanged(
        queryClient,
        changes.map((change) => change.id),
      ),
  });
}

/**
 * 担当者・レビュアーの一括変更を元に戻す要求。変えた行を、変更前の値ごとに 1 つの要求にまとめる
 */
export function bulkAssignmentUndoRequests(
  changes: readonly { id: number; previous: number | null }[],
): BulkAssignmentParams[] {
  return groupIdsByPrevious(changes).map(({ previous, ids }) => ({
    findingIds: ids,
    userId: previous,
  }));
}

/** bulkAssignmentUndoRequests の要求を順に送る。途中で失敗したら、それまでに戻した件数を通知に示す */
export function useUndoBulkAssignmentMutation(role: BulkAssignmentRole) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requests: readonly BulkAssignmentParams[]) =>
      sendUndoRequests(
        requests,
        (request) => request.findingIds,
        async (request) =>
          (await bulkAssignmentApi(role, request)).changes.map((change) => change.id),
      ),
    meta: {
      successMessage: (undoneIds: number[]) => `${undoneIds.length}件を元に戻しました`,
      errorMessage: "一括変更を元に戻せませんでした",
    },
    // 途中で失敗しても、それまでの要求で戻した行がある
    onSettled: (_data, _error, requests) =>
      invalidateBulkChanged(
        queryClient,
        requests.flatMap((request) => request.findingIds),
      ),
  });
}
