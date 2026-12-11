// @vitest-environment jsdom
import type { TestItemListResponse, TestItemResponse, TestMatrixResponse } from "@riskarm/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { testItemsKeys } from "../../shared/api/query-keys";
import { buildTestMatrix } from "../../test/fixtures";
import { createTestQueryClient } from "../../test/test-utils";
import type { TestItemPatch } from "./api";
import * as api from "./api";
import { bulkUndoRequests, useUpdateTestItemMutation } from "./use-test-items";

vi.mock("./api", () => ({
  fetchTestMatrixApi: vi.fn(),
  fetchTestItemApi: vi.fn(),
  updateTestItemApi: vi.fn(),
  fetchUserTestItemsApi: vi.fn(),
  fetchDomainTestItemsApi: vi.fn(),
}));

const matrix: TestMatrixResponse = buildTestMatrix({
  endpoints: [{ id: 1, method: "GET", origin: "", path: "/a" }],
  perspectives: [{ id: 2, title: "XSS", category: "入力", sortOrder: 0 }],
  cells: [[10, 1, 2, "NOT_STARTED", "UNDETERMINED", null]],
});

const response = (fields: Partial<TestItemResponse>): TestItemResponse => ({
  id: 10,
  domainId: 1,
  endpointId: 1,
  flowId: null,
  perspectiveId: 2,
  progress: "NOT_STARTED",
  result: "UNDETERMINED",
  assigneeUserId: null,
  note: "",
  version: 1,
  deleted: false,
  deletedAt: null,
  createdAt: "",
  updatedAt: "",
  ...fields,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const LIST_KEY = testItemsKeys.domainList(
  1,
  { page: 1, pageSize: 50, sort: "progress", order: "asc" },
  {},
);

function setup() {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(testItemsKeys.matrix(1), matrix);
  queryClient.setQueryData<TestItemListResponse>(LIST_KEY, {
    items: [
      {
        ...response({}),
        domain: { id: 1, name: "対象", deleted: false },
        endpoint: { method: "GET", origin: "", path: "/a" },
        flow: null,
        perspective: { title: "XSS", category: "入力", sortOrder: 0 },
        assignee: null,
      },
    ],
    total: 1,
    page: 1,
    pageSize: 50,
  });
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useUpdateTestItemMutation(1), { wrapper });
  const update = (id: number, patch: TestItemPatch) => result.current.mutate({ id, patch });
  const cell = () =>
    queryClient.getQueryData<TestMatrixResponse>(testItemsKeys.matrix(1))?.cells[0];
  const listItem = () => queryClient.getQueryData<TestItemListResponse>(LIST_KEY)?.items[0];
  return { update, cell, listItem, invalidate, queryClient };
}

describe("useUpdateTestItemMutation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("送信前にセルへ反映し、失敗したらその項目だけ取り直して戻す。マトリクスは取り直さない", async () => {
    const request = deferred<TestItemResponse>();
    vi.mocked(api.updateTestItemApi).mockReturnValue(request.promise);
    vi.mocked(api.fetchTestItemApi).mockResolvedValue(
      response({}) as unknown as Awaited<ReturnType<typeof api.fetchTestItemApi>>,
    );
    const { update, cell, listItem, invalidate } = setup();

    act(() => update(10, { result: "VULNERABLE" }));
    await waitFor(() => expect(cell()?.[4]).toBe("VULNERABLE"));
    expect(listItem()?.result).toBe("VULNERABLE");
    expect(api.updateTestItemApi).toHaveBeenCalledWith(10, { result: "VULNERABLE" });

    await act(async () => request.reject(new ApiError(500, null, "失敗")));
    await waitFor(() => expect(cell()?.[4]).toBe("UNDETERMINED"));
    expect(listItem()?.result).toBe("UNDETERMINED");
    expect(api.fetchTestItemApi).toHaveBeenCalledWith(10);
    expect(invalidate).not.toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: testItemsKeys.matrix(1) }),
    );
  });

  it("ドメインの一覧の行にも送信前に反映し、一覧は取り直さない", async () => {
    const request = deferred<TestItemResponse>();
    vi.mocked(api.updateTestItemApi).mockReturnValue(request.promise);
    const { update, listItem, invalidate } = setup();

    act(() => update(10, { progress: "WIP", assigneeUserId: 3 }));
    await waitFor(() => expect(listItem()).toMatchObject({ progress: "WIP", assigneeUserId: 3 }));

    await act(async () =>
      request.resolve(response({ progress: "WIP", assigneeUserId: 3, updatedAt: "2026-10-01" })),
    );
    await waitFor(() => expect(listItem()?.updatedAt).toBe("2026-10-01"));
    expect(invalidate).not.toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: testItemsKeys.domainLists(1) }),
    );
  });

  it("ページや検索の条件を変えた直後の一覧の初回の取得は、更新で止めない", async () => {
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    const { update, queryClient } = setup();
    const nextKey = testItemsKeys.domainList(
      1,
      { page: 2, pageSize: 50, sort: "progress", order: "asc" },
      {},
    );
    const page = deferred<TestItemListResponse>();
    const fetching = queryClient.fetchQuery({ queryKey: nextKey, queryFn: () => page.promise });

    act(() => update(10, { result: "PASSED" }));
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalled());
    page.resolve({ items: [], total: 0, page: 2, pageSize: 50 });
    await expect(fetching).resolves.toMatchObject({ page: 2 });
  });

  it("作成や一括変更の後の一覧の取り直しは、更新で止めずに結果を反映する", async () => {
    vi.mocked(api.updateTestItemApi).mockReturnValue(new Promise(() => {}));
    const refetched = deferred<TestItemListResponse>();
    vi.mocked(api.fetchDomainTestItemsApi).mockReturnValue(refetched.promise);
    const { update, listItem, queryClient } = setup();
    await queryClient.invalidateQueries({ queryKey: LIST_KEY, refetchType: "none" });
    const refetching = queryClient.fetchQuery({
      queryKey: LIST_KEY,
      queryFn: () => api.fetchDomainTestItemsApi(1, LIST_KEY[3], {}),
    });

    act(() => update(10, { result: "PASSED" }));
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalled());
    const current = queryClient.getQueryData<TestItemListResponse>(LIST_KEY);
    refetched.resolve({
      ...(current as TestItemListResponse),
      items: (current as TestItemListResponse).items.map((item) => ({
        ...item,
        assigneeUserId: 3,
      })),
    });
    await refetching;
    expect(listItem()?.assigneeUserId).toBe(3);
  });

  it("止めなかった取得の後に続けて更新したら、最後の更新の後に一度だけ取り直す", async () => {
    vi.mocked(api.updateTestItemApi).mockImplementation(async (_id, patch) => response(patch));
    vi.mocked(api.fetchDomainTestItemsApi).mockReturnValue(new Promise(() => {}));
    const { update, invalidate, queryClient } = setup();
    await queryClient.invalidateQueries({ queryKey: LIST_KEY, refetchType: "none" });
    void queryClient.fetchQuery({
      queryKey: LIST_KEY,
      queryFn: () => api.fetchDomainTestItemsApi(1, LIST_KEY[3], {}),
    });
    invalidate.mockClear();

    act(() => {
      update(10, { result: "PASSED" });
      update(10, { progress: "WIP" });
    });
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: testItemsKeys.domainLists(1) }),
    );
    expect(
      invalidate.mock.calls.filter(
        ([filters]) =>
          JSON.stringify(filters?.queryKey) === JSON.stringify(testItemsKeys.domainLists(1)),
      ),
    ).toHaveLength(1);
  });

  it("失敗のあとに項目も取り直せなければ、マトリクスと一覧ごと取り直す", async () => {
    vi.mocked(api.updateTestItemApi).mockRejectedValue(new ApiError(500, null, "失敗"));
    vi.mocked(api.fetchTestItemApi).mockRejectedValue(new Error("接続できません"));
    const { update, invalidate } = setup();

    act(() => update(10, { result: "VULNERABLE" }));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: testItemsKeys.matrix(1) }),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: testItemsKeys.domainLists(1) });
  });

  it("同じセルの更新は順に送り、先の失敗で後の変更を消さない", async () => {
    const first = deferred<TestItemResponse>();
    const second = deferred<TestItemResponse>();
    vi.mocked(api.updateTestItemApi)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { update, cell } = setup();

    act(() => {
      update(10, { progress: "WIP" });
      update(10, { progress: "COMPLETED" });
    });
    await waitFor(() => expect(cell()?.[3]).toBe("COMPLETED"));
    expect(api.updateTestItemApi).toHaveBeenCalledTimes(1);

    await act(async () => first.reject(new ApiError(500, null, "失敗")));
    await waitFor(() => expect(api.updateTestItemApi).toHaveBeenCalledTimes(2));
    expect(cell()?.[3]).toBe("COMPLETED");
    // 後の更新が残っている間は取り直さない（後の応答で確定する）
    expect(api.fetchTestItemApi).not.toHaveBeenCalled();

    // 他のユーザーが同時に担当を変えていれば、最後の応答でその値も反映する
    await act(async () => second.resolve(response({ progress: "COMPLETED", assigneeUserId: 3 })));
    await waitFor(() => expect(cell()).toEqual([10, 1, 2, "COMPLETED", "UNDETERMINED", 3]));
  });
});

describe("bulkUndoRequests", () => {
  const before = [
    { id: 1, progress: "WIP", result: "PASSED", assigneeUserId: 2 },
    { id: 2, progress: "NOT_STARTED", result: "PASSED", assigneeUserId: null },
    { id: 3, progress: "WIP", result: "VULNERABLE", assigneeUserId: null },
    // 削除されていたなどでサーバーが変更しなかった行
    { id: 4, progress: "BLOCKED", result: "SUSPICIOUS", assigneeUserId: 3 },
  ] as const;

  it("変更した行だけを、変更前の値ごとに 1 つの要求にまとめる", () => {
    expect(bulkUndoRequests("progress", before, [1, 2, 3])).toEqual([
      { testItemIds: [1, 3], progress: "WIP" },
      { testItemIds: [2], progress: "NOT_STARTED" },
    ]);
    // 未割当（null）も 1 つの値としてまとめる
    expect(bulkUndoRequests("assigneeUserId", before, [1, 2, 3])).toEqual([
      { testItemIds: [1], assigneeUserId: 2 },
      { testItemIds: [2, 3], assigneeUserId: null },
    ]);
    expect(bulkUndoRequests("result", before, [])).toEqual([]);
  });
});
