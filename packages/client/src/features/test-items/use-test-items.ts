import type {
  TestItemDetailResponse,
  TestItemListResponse,
  TestItemResponse,
  TestMatrixCell,
  TestMatrixResponse,
} from "@riskarm/shared";
import {
  keepPreviousData,
  type Query,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { groupIdsByPrevious, sendUndoRequests } from "../../shared/api/bulk-undo";
import type { TestItemFilters } from "../../shared/api/list-filters";
import { testItemsKeys } from "../../shared/api/query-keys";
import { refetchAfterLastInScope, reserveScopeRefetch } from "../../shared/api/scope-refetch";
import { createBulkUndoToast } from "../../shared/components/bulk-undo-toast";
import type { ListParams } from "../../shared/hooks/use-list-params";
import {
  bulkUpdateTestItemsApi,
  expandTestItemsApi,
  fetchDomainTestItemsApi,
  fetchTestItemApi,
  fetchTestMatrixApi,
  fetchUserTestItemsApi,
  type TestItemBulkUpdateParams,
  type TestItemFields,
  type TestItemPatch,
  updateTestItemApi,
} from "./api";

export function useTestMatrixQuery(domainId: number) {
  return useQuery({
    queryKey: testItemsKeys.matrix(domainId),
    queryFn: () => fetchTestMatrixApi(domainId),
  });
}

export function useTestItemQuery(id: number | null) {
  return useQuery({
    queryKey: testItemsKeys.detail(id ?? 0),
    queryFn: () => fetchTestItemApi(id ?? 0),
    enabled: id !== null && id > 0,
  });
}

export function useDomainTestItemsQuery(
  domainId: number,
  params: ListParams,
  filters: TestItemFilters,
) {
  return useQuery({
    queryKey: testItemsKeys.domainList(domainId, params, filters),
    queryFn: () => fetchDomainTestItemsApi(domainId, params, filters),
    placeholderData: keepPreviousData,
  });
}

export function useUserTestItemsQuery(userId: number, params: ListParams) {
  return useQuery({
    queryKey: testItemsKeys.user(userId, params),
    queryFn: () => fetchUserTestItemsApi(userId, params),
    placeholderData: keepPreviousData,
    enabled: userId > 0,
  });
}

type CachedFields = Partial<
  TestItemFields & Pick<TestItemResponse, "note" | "version" | "updatedAt">
>;

function withFields(cell: TestMatrixCell, fields: CachedFields): TestMatrixCell {
  const [id, targetId, perspectiveId, progress, result, assigneeUserId] = cell;
  return [
    id,
    targetId,
    perspectiveId,
    fields.progress ?? progress,
    fields.result ?? result,
    fields.assigneeUserId === undefined ? assigneeUserId : fields.assigneeUserId,
  ];
}

/** マトリクスの該当セル、ドメインの一覧の該当行、詳細のキャッシュを書き換える（取り直さない） */
function writeFields(
  queryClient: QueryClient,
  domainId: number,
  id: number,
  fields: CachedFields,
): void {
  queryClient.setQueryData<TestMatrixResponse>(
    testItemsKeys.matrix(domainId),
    (data) =>
      data && {
        ...data,
        cells: data.cells.map((cell) => (cell[0] === id ? withFields(cell, fields) : cell)),
        flowCells: data.flowCells.map((cell) => (cell[0] === id ? withFields(cell, fields) : cell)),
      },
  );
  // 一覧は検索の条件やソートから外れても次の取得まで同じ位置に残す（操作中の行を動かさない）
  queryClient.setQueriesData<TestItemListResponse>(
    { queryKey: testItemsKeys.domainLists(domainId) },
    (data) =>
      data && {
        ...data,
        items: data.items.map((item) =>
          item.id === id ? { ...item, ...pickListFields(fields) } : item,
        ),
      },
  );
  queryClient.setQueryData<TestItemDetailResponse>(
    testItemsKeys.detail(id),
    (data) => data && { ...data, ...fields },
  );
}

/** 一覧の行は本文（note）を持たない */
const pickListFields = ({ note: _note, ...fields }: CachedFields) => fields;

const savedFields = ({
  progress,
  result,
  assigneeUserId,
  note,
  version,
  updatedAt,
}: TestItemResponse) => ({ progress, result, assigneeUserId, note, version, updatedAt });

/** 値を持ち、無効化されていない（取り直しが不要な）クエリの取得。止めても今の値に戻るだけ */
const isPlainRefetch = (query: Query) =>
  query.state.data !== undefined && !query.state.isInvalidated;

interface UpdateVariables {
  id: number;
  patch: TestItemPatch;
}

/**
 * 診断項目の更新。進捗・結果・担当は送る前にマトリクスと詳細へ反映する（invalidate しない）。
 * 同じドメインの更新は scope で1件ずつ送り、同じ項目の後の更新が残っている間は応答で上書きしない。
 * 失敗したらその項目だけ取り直してセルに戻す（同じセルの連続した失敗でも正しい値になる）。
 */
export function useUpdateTestItemMutation(domainId: number) {
  const queryClient = useQueryClient();
  const scopeId = `test-items:${domainId}`;
  // 呼ばれている mutation 自身も、コールバックの間は pending として数えられる
  const hasLaterUpdate = (id: number) =>
    queryClient.isMutating({
      predicate: (mutation) =>
        mutation.options.scope?.id === scopeId &&
        (mutation.state.variables as UpdateVariables | undefined)?.id === id,
    }) > 1;

  return useMutation({
    mutationFn: ({ id, patch }: UpdateVariables) => updateTestItemApi(id, patch),
    scope: { id: scopeId },
    meta: {
      errorMessage: "診断項目の更新に失敗しました",
      // メモの競合はパネルが入力を残したまま示す
      handledErrorStatuses: [409],
    },
    onMutate: async ({ id, patch }) => {
      // メモは楽観的に反映せず、version の一致を条件に保存する
      if ("note" in patch) return;
      testItemBulkToast.dismissForRowChange(id, Object.keys(patch));
      const domainKeys = [testItemsKeys.matrix(domainId), testItemsKeys.domainLists(domainId)];
      const keepsFetching = (queryKey: readonly unknown[]) =>
        queryClient.isFetching({ queryKey, predicate: (query) => !isPlainRefetch(query) }) > 0;
      if (domainKeys.some(keepsFetching)) {
        reserveScopeRefetch(queryClient, scopeId);
      }
      await Promise.all([
        queryClient.cancelQueries({
          queryKey: testItemsKeys.matrix(domainId),
          predicate: isPlainRefetch,
        }),
        // 初回の取得（ページや検索の条件を変えた直後）と、作成・一括変更の後の取り直しは止めない。
        // 止めると取り直されないまま空や古い値で残る
        queryClient.cancelQueries({
          queryKey: testItemsKeys.domainLists(domainId),
          predicate: isPlainRefetch,
        }),
        queryClient.cancelQueries({ queryKey: testItemsKeys.detail(id) }),
      ]);
      writeFields(queryClient, domainId, id, patch);
    },
    onSuccess: (updated, { id }) => {
      if (hasLaterUpdate(id)) return;
      writeFields(queryClient, domainId, id, savedFields(updated));
      // 担当者名と関連 Finding は詳細を取り直して揃える
      queryClient.invalidateQueries({ queryKey: testItemsKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: testItemsKeys.users() });
    },
    onSettled: () => {
      // 止めなかった取得（初回・無効化後の取り直し）は保存より前に読んだ値を返すことがあるので取り直す。
      // 続けて更新しているときは、全件の取得を更新ごとに繰り返さないよう最後の更新でまとめて1回にする
      refetchAfterLastInScope(queryClient, scopeId, () =>
        invalidateDomainItems(queryClient, domainId),
      );
    },
    onError: async (_error, { id }) => {
      if (hasLaterUpdate(id)) return;
      try {
        const latest = await queryClient.fetchQuery({
          queryKey: testItemsKeys.detail(id),
          queryFn: () => fetchTestItemApi(id),
        });
        writeFields(queryClient, domainId, id, savedFields(latest));
      } catch (error) {
        console.error("更新に失敗した診断項目を取り直せませんでした", id, error);
        // 表示が保存済みの値と食い違ったままにしないよう、マトリクスと一覧ごと取り直す
        await invalidateDomainItems(queryClient, domainId);
      }
    },
  });
}

/** 作成と一括変更の後に、件数や並びが変わる表示を取り直す */
function invalidateDomainItems(queryClient: QueryClient, domainId: number) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: testItemsKeys.matrix(domainId) }),
    queryClient.invalidateQueries({ queryKey: testItemsKeys.domainLists(domainId) }),
  ]);
}

/** エンドポイントか遷移フロー × 診断観点の診断項目をまとめて作る。結果はダイアログが示す */
export function useExpandTestItemsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      params: ({ endpointIds: number[] } | { flowIds: number[] }) & { perspectiveIds: number[] },
    ) => expandTestItemsApi(domainId, params),
    meta: { errorMessage: "診断項目の作成に失敗しました" },
    onSuccess: () => invalidateDomainItems(queryClient, domainId),
  });
}

/** 一括変更と元に戻した後に、変わった項目を表示しているものを取り直す */
function invalidateBulkUpdated(
  queryClient: QueryClient,
  domainId: number,
  testItemIds: readonly number[],
) {
  invalidateDomainItems(queryClient, domainId);
  queryClient.invalidateQueries({ queryKey: testItemsKeys.users() });
  for (const id of testItemIds) {
    queryClient.invalidateQueries({ queryKey: testItemsKeys.detail(id) });
  }
}

/** 一括変更の結果と「元に戻す」を出すトースト */
export const testItemBulkToast =
  createBulkUndoToast<keyof TestItemFields>("test-items-bulk-update");

/** 選んだ項目の値をまとめて変える。成功の通知は、元に戻す操作を添えて画面側が出す */
export function useBulkUpdateTestItemsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: TestItemBulkUpdateParams) => bulkUpdateTestItemsApi(domainId, params),
    meta: { errorMessage: "診断項目の一括変更に失敗しました" },
    onSuccess: ({ updatedIds }) => invalidateBulkUpdated(queryClient, domainId, updatedIds),
  });
}

/**
 * 一括変更を元に戻す要求。サーバーが変更した行（updatedIds）だけを、変更前の値ごとに 1 つの要求にまとめる。
 * before は変更前の各行の値
 */
export function bulkUndoRequests<K extends keyof TestItemFields>(
  field: K,
  before: readonly ({ id: number } & Pick<TestItemFields, K>)[],
  updatedIds: readonly number[],
): TestItemBulkUpdateParams[] {
  const updated = new Set(updatedIds);
  const changes = before
    .filter((item) => updated.has(item.id))
    .map((item) => ({ id: item.id, previous: item[field] }));
  return groupIdsByPrevious(changes).map(({ previous, ids }) => ({
    testItemIds: ids,
    [field]: previous,
  }));
}

/**
 * bulkUndoRequests の要求を順に送る。途中で失敗したら残りは送らず、
 * それまでに戻した行があれば、その件数を失敗の通知に示す
 */
export function useUndoBulkUpdateMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requests: readonly TestItemBulkUpdateParams[]) =>
      sendUndoRequests(
        requests,
        (request) => request.testItemIds,
        async (request) => (await bulkUpdateTestItemsApi(domainId, request)).updatedIds,
      ),
    meta: {
      successMessage: (updatedIds: number[]) => `${updatedIds.length}件を元に戻しました`,
      errorMessage: "一括変更を元に戻せませんでした",
    },
    // 途中で失敗しても、それまでの要求で戻した行がある
    onSettled: (_data, _error, requests) =>
      invalidateBulkUpdated(
        queryClient,
        domainId,
        requests.flatMap((request) => request.testItemIds),
      ),
  });
}
