// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { testItemsKeys } from "../../shared/api/query-keys";
import { createTestQueryClient } from "../../test/test-utils";
import {
  useCreateFlowMutation,
  useDeleteFlowMutation,
  useRestoreFlowMutation,
  useUpdateFlowMutation,
} from "./use-flows";

vi.mock("./api", () => ({
  createFlowApi: vi.fn(async () => ({ id: 5 })),
  updateFlowApi: vi.fn(async () => ({ id: 5 })),
  deleteFlowApi: vi.fn(async () => undefined),
  restoreFlowApi: vi.fn(async () => ({ id: 5 })),
}));

// biome-ignore lint/suspicious/noExplicitAny: 各 mutation の引数の型は表で決まる
type AnyMutationHook = () => { mutateAsync: (input: any) => Promise<unknown> };

describe("遷移フローの変更", () => {
  // 診断項目のマトリクス・一覧・詳細は遷移フローの名前と削除済みかどうかを表示する
  it.each<[string, AnyMutationHook, unknown]>([
    ["追加", () => useCreateFlowMutation(1), {}],
    ["更新", () => useUpdateFlowMutation(1), { id: 5, params: {} }],
    ["削除", () => useDeleteFlowMutation(1), 5],
    ["復元", () => useRestoreFlowMutation(1), 5],
  ])(
    "%s したら、ドメインの診断項目の古いキャッシュを消し、詳細を無効化する",
    async (_name, useHook, input) => {
      const queryClient = createTestQueryClient();
      const derivedKeys = [
        testItemsKeys.matrix(1),
        [...testItemsKeys.domainLists(1), { page: 1 }],
        [...testItemsKeys.users(), 2],
      ];
      for (const key of derivedKeys) queryClient.setQueryData(key, { stale: true });
      queryClient.setQueryData(testItemsKeys.detail(3), { id: 3 });
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(useHook, { wrapper });

      await act(() => result.current.mutateAsync(input));

      for (const key of derivedKeys) expect(queryClient.getQueryData(key)).toBeUndefined();
      expect(queryClient.getQueryState(testItemsKeys.detail(3))?.isInvalidated).toBe(true);
    },
  );
});
