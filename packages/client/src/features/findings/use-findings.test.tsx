import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findingsKeys, testItemsKeys } from "../../shared/api/query-keys";
import { createTestQueryClient } from "../../test/test-utils";
import * as domainApi from "../domains/api";
import {
  useDeleteDomainMutation,
  useRestoreDomainMutation,
  useUpdateDomainMutation,
} from "../domains/use-domains";
import * as findingApi from "./api";
import {
  useCreateFindingMutation,
  useUpdateFindingLinksMutation,
  useUpdateFindingMutation,
} from "./use-findings";

vi.mock("./api", () => ({ createFindingApi: vi.fn(), updateFindingApi: vi.fn() }));
vi.mock("../domains/api", () => ({
  updateDomainApi: vi.fn(),
  deleteDomainApi: vi.fn(),
  bulkDeleteDomainsApi: vi.fn(),
  bulkRestoreDomainsApi: vi.fn(),
  restoreDomainApi: vi.fn(),
}));

// 担当・レビューの一覧も Finding の一覧なので、Finding やドメインが変わったら取り直す
describe("Finding とドメインの変更で無効化する一覧", () => {
  beforeEach(() => vi.clearAllMocks());

  type MutateHook = () => { mutateAsync: (variables: never) => Promise<unknown> };
  it.each<[string, MutateHook, unknown]>([
    ["Finding の作成", () => useCreateFindingMutation(1), { title: "t" }],
    ["Finding の更新", () => useUpdateFindingMutation(1), { title: "t", version: 1 }],
    ["ドメインの更新", () => useUpdateDomainMutation(1), { name: "改名" }],
    ["ドメインの削除", () => useDeleteDomainMutation(), 1],
    ["ドメインの復元", () => useRestoreDomainMutation(), 1],
  ])("%s はユーザーの担当・レビュー一覧も無効化する", async (_, useHook, variables) => {
    vi.mocked(findingApi.createFindingApi).mockResolvedValue({} as findingApi.Finding);
    vi.mocked(findingApi.updateFindingApi).mockResolvedValue({} as findingApi.Finding);
    vi.mocked(domainApi.deleteDomainApi).mockResolvedValue({ success: true, id: 1 });
    vi.mocked(domainApi.updateDomainApi).mockResolvedValue({} as domainApi.Domain);
    vi.mocked(domainApi.restoreDomainApi).mockResolvedValue({} as domainApi.Domain);
    const queryClient = createTestQueryClient();
    const params = { page: 1, pageSize: 50, sort: "updatedAt", order: "desc" } as const;
    const userLists = [
      findingsKeys.userList(2, "findings", params),
      findingsKeys.userList(2, "reviews", params),
    ];
    for (const key of userLists) queryClient.setQueryData(key, { items: [] });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(useHook, { wrapper });
    await act(() => result.current.mutateAsync(variables as never));

    for (const key of userLists) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });
});

it("紐づけを保存すると、関連 Finding を表示する診断項目の詳細を取り直す", async () => {
  vi.mocked(findingApi.updateFindingApi).mockResolvedValue({ id: 1 } as findingApi.Finding);
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(testItemsKeys.detail(5), { id: 5, relatedFindings: [] });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  const { result } = renderHook(() => useUpdateFindingLinksMutation(1), { wrapper });
  await act(() => result.current.mutateAsync({ testItemIds: [5] } as never));

  expect(queryClient.getQueryState(testItemsKeys.detail(5))?.isInvalidated).toBe(true);
});
