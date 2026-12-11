// @vitest-environment jsdom
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { authzKeys, endpointsKeys, testItemsKeys } from "../../shared/api/query-keys";
import { createTestQueryClient } from "../../test/test-utils";
import {
  useCreateEndpointMutation,
  useDeleteEndpointMutation,
  useImportEndpointsMutation,
  useRestoreEndpointMutation,
  useUpdateEndpointMutation,
} from "./use-endpoints";

vi.mock("./api", () => ({
  createEndpointApi: vi.fn(async () => ({ id: 5 })),
  updateEndpointApi: vi.fn(async () => ({ id: 5 })),
  importEndpointsApi: vi.fn(async () => ({ created: 1, skipped: 0 })),
  deleteEndpointApi: vi.fn(async () => undefined),
  restoreEndpointApi: vi.fn(async () => ({ id: 5 })),
}));

// biome-ignore lint/suspicious/noExplicitAny: 各 mutation の引数の型は表で決まる
type AnyMutationHook = () => { mutateAsync: (input: any) => Promise<unknown> };

const MUTATIONS: [string, AnyMutationHook, unknown][] = [
  ["追加", () => useCreateEndpointMutation(1), {}],
  ["更新", () => useUpdateEndpointMutation(1), { id: 5, params: {} }],
  ["インポート", () => useImportEndpointsMutation(1), []],
  ["削除", () => useDeleteEndpointMutation(1), 5],
  ["復元", () => useRestoreEndpointMutation(1), 5],
];

describe("エンドポイントの変更", () => {
  // マトリクス・診断項目の一覧・認可マトリクスはエンドポイントの一覧から作る。表示していないタブのものは
  // 無効化しても取り直されず、次に開いたとき古い内容が先に出るので、キャッシュから消す
  it.each(MUTATIONS)(
    "%s したら、ドメインの診断項目と認可マトリクスの古いキャッシュを消す",
    async (_name, useHook, input) => {
      const queryClient = createTestQueryClient();
      const derivedKeys = [
        testItemsKeys.matrix(1),
        [...testItemsKeys.domainLists(1), { page: 1 }],
        [...testItemsKeys.users(), 2],
        authzKeys.domain(1),
      ];
      for (const key of derivedKeys) queryClient.setQueryData(key, { stale: true });
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(useHook, { wrapper });

      await act(() => result.current.mutateAsync(input));

      for (const key of derivedKeys) expect(queryClient.getQueryData(key)).toBeUndefined();
    },
  );

  // 追加のパネルを閉じることとインポートの結果の画面への移動を、一覧の取り直しの間待たせない
  it.each(MUTATIONS.filter(([name]) => name === "追加" || name === "インポート"))(
    "%s は一覧の取り直しの前に完了する",
    async (_name, useHook, input) => {
      const queryClient = createTestQueryClient();
      const listKey = endpointsKeys.list(1, {
        page: 1,
        pageSize: 25,
        sort: "path",
        order: "asc",
      });
      queryClient.setQueryData(listKey, { items: [] });
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(
        () => {
          // 表示中の一覧。取り直しは終わらない
          useQuery({
            queryKey: listKey,
            queryFn: () => new Promise(() => {}),
            staleTime: Infinity,
          });
          return useHook();
        },
        { wrapper },
      );

      await act(() => result.current.mutateAsync(input));

      expect(queryClient.getQueryState(listKey)?.fetchStatus).toBe("fetching");
    },
  );
});
