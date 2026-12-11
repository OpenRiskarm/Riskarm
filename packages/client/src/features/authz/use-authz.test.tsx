// @vitest-environment jsdom
import type {
  AuthzCellResponse,
  AuthzMatrixPageResponse,
  DomainRoleResponse,
} from "@riskarm/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { authzKeys } from "../../shared/api/query-keys";
import { createTestQueryClient } from "../../test/test-utils";
import type { AuthzCellPatch } from "./api";
import * as api from "./api";
import {
  useCreateRoleMutation,
  useDeleteRoleMutation,
  useRenameRoleMutation,
  useReorderRolesMutation,
  useSplitEndpointMutation,
  useUpsertAuthzCellMutation,
} from "./use-authz";

vi.mock("./api", () => ({
  upsertAuthzCellApi: vi.fn(),
  splitEndpointApi: vi.fn(),
  reorderRolesApi: vi.fn(),
  createRoleApi: vi.fn(),
  renameRoleApi: vi.fn(),
  deleteRoleApi: vi.fn(),
}));

const matrix: AuthzMatrixPageResponse = {
  roles: [
    { id: 1, name: "管理者", sortOrder: 0 },
    { id: 2, name: "一般", sortOrder: 1 },
  ],
  endpoints: [{ id: 1, method: "GET", origin: "", path: "/admin" }],
  cells: [
    { endpointId: 1, roleId: 1, target: "OWN", expected: "ALLOW", actual: "ALLOW", note: "メモ" },
  ],
  splitEndpointIds: [],
  findings: [],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(authzKeys.matrix(1), matrix);
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useUpsertAuthzCellMutation(1), { wrapper });
  const update = (roleId: number, patch: AuthzCellPatch) =>
    result.current.mutate({ key: { endpointId: 1, roleId, target: "OWN" }, patch });
  const cell = (roleId: number) =>
    queryClient
      .getQueryData<AuthzMatrixPageResponse>(authzKeys.matrix(1))
      ?.cells.find((c) => c.roleId === roleId);
  return { update, cell, invalidate, queryClient };
}

const saved = (roleId: number, fields: Partial<AuthzCellResponse>): AuthzCellResponse => ({
  endpointId: 1,
  roleId,
  target: "OWN",
  expected: null,
  actual: "UNVERIFIED",
  note: "",
  updatedAt: "",
  ...fields,
});

describe("useUpsertAuthzCellMutation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("行の無いセルは既定値に送った値だけを重ねて加え、既存のセルは送った値だけを変える", async () => {
    vi.mocked(api.upsertAuthzCellApi).mockReturnValue(new Promise(() => {}));
    const { update, cell } = setup();

    act(() => update(2, { actual: "DENY" }));
    await waitFor(() =>
      expect(cell(2)).toEqual({
        endpointId: 1,
        roleId: 2,
        target: "OWN",
        expected: null,
        actual: "DENY",
        note: "",
      }),
    );
    act(() => update(1, { expected: "DENY" }));
    await waitFor(() => expect(cell(1)).toMatchObject({ expected: "DENY", note: "メモ" }));
  });

  it("同じ scope に分割の変更が待っていても、セルの更新は成功として終わる", async () => {
    const upsert = deferred<AuthzCellResponse>();
    vi.mocked(api.upsertAuthzCellApi).mockReturnValueOnce(upsert.promise);
    vi.mocked(api.splitEndpointApi).mockReturnValue(new Promise(() => {}));
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(authzKeys.matrix(1), matrix);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => ({ upsert: useUpsertAuthzCellMutation(1), split: useSplitEndpointMutation(1) }),
      { wrapper },
    );

    let saving!: Promise<unknown>;
    act(() => {
      saving = result.current.upsert.mutateAsync({
        key: { endpointId: 1, roleId: 2, target: "OWN" },
        patch: { note: "メモ" },
      });
    });
    act(() => result.current.split.mutate({ endpointId: 1, split: true }));
    await act(async () => upsert.resolve(saved(2, { note: "メモ" })));
    await expect(saving).resolves.toMatchObject({ note: "メモ" });
  });

  it("失敗したら送る前の値に戻し、残りの更新が終わってから表を1回取り直す", async () => {
    const first = deferred<AuthzCellResponse>();
    const second = deferred<AuthzCellResponse>();
    vi.mocked(api.upsertAuthzCellApi)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { update, cell, invalidate } = setup();

    act(() => update(1, { actual: "DENY" }));
    act(() => update(2, { actual: "ALLOW" }));
    await waitFor(() => expect(cell(2)?.actual).toBe("ALLOW"));

    await act(async () => first.reject(new ApiError(500, null, "失敗")));
    await waitFor(() => expect(cell(1)?.actual).toBe("ALLOW"));
    // 取り直しは scope の残りの更新が終わってから1回だけ行う
    expect(invalidate).not.toHaveBeenCalled();

    await act(async () => second.resolve(saved(2, { actual: "ALLOW" })));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: authzKeys.matrix(1) }));
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("表の取得中に更新を始めたら取得を取り消し、更新が終わってから取り直す", async () => {
    const request = deferred<AuthzCellResponse>();
    vi.mocked(api.upsertAuthzCellApi).mockReturnValue(request.promise);
    const { update, invalidate, queryClient } = setup();
    // 失敗後の取り直しなど、返らない取得が進んでいる状態
    void queryClient.fetchQuery({
      queryKey: authzKeys.matrix(1),
      queryFn: () => new Promise<AuthzMatrixPageResponse>(() => {}),
    });

    act(() => update(2, { actual: "DENY" }));
    await waitFor(() => expect(api.upsertAuthzCellApi).toHaveBeenCalled());
    expect(invalidate).not.toHaveBeenCalled();

    await act(async () => request.resolve(saved(2, { actual: "DENY" })));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: authzKeys.matrix(1) }));
  });

  it("同じセルの後の更新が残っている間は、先の応答や失敗で表示を戻さない", async () => {
    const first = deferred<AuthzCellResponse>();
    const second = deferred<AuthzCellResponse>();
    vi.mocked(api.upsertAuthzCellApi)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { update, cell } = setup();

    act(() => update(1, { actual: "DENY" }));
    act(() => update(1, { actual: "UNVERIFIED" }));
    await waitFor(() => expect(cell(1)?.actual).toBe("UNVERIFIED"));

    await act(async () => first.resolve(saved(1, { expected: "ALLOW", actual: "DENY" })));
    expect(cell(1)?.actual).toBe("UNVERIFIED");

    await act(async () => second.resolve(saved(1, { expected: "ALLOW", note: "保存済み" })));
    await waitFor(() => expect(cell(1)).toMatchObject({ actual: "UNVERIFIED", note: "保存済み" }));
  });

  it("同じセルの後の更新が残っている間は、先の失敗で送る前の値に戻さない", async () => {
    const first = deferred<AuthzCellResponse>();
    vi.mocked(api.upsertAuthzCellApi)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(new Promise(() => {}));
    const { update, cell } = setup();

    act(() => update(1, { actual: "DENY" }));
    act(() => update(1, { actual: "UNVERIFIED" }));
    await act(async () => first.reject(new ApiError(500, null, "失敗")));
    expect(cell(1)?.actual).toBe("UNVERIFIED");
  });
});

describe("useReorderRolesMutation", () => {
  it("先の並べ替えが失敗しても後の並べ替えの応答の順で列を並べ、最後に1回だけ表を取り直す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = deferred<AuthzMatrixPageResponse["roles"]>();
    const second = deferred<AuthzMatrixPageResponse["roles"]>();
    vi.mocked(api.reorderRolesApi)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(authzKeys.matrix(1), matrix);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    // 発生箇所のロールの選択肢は毎回取り直すので、表の取り直しだけを数える
    const matrixRefetches = () =>
      invalidate.mock.calls.filter(
        ([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(authzKeys.matrix(1)),
      ).length;
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useReorderRolesMutation(1), { wrapper });
    const roleIds = () =>
      queryClient
        .getQueryData<AuthzMatrixPageResponse>(authzKeys.matrix(1))
        ?.roles.map((r) => r.id);

    act(() => result.current.mutate([2, 1]));
    act(() => result.current.mutate([1, 2]));
    await waitFor(() => expect(roleIds()).toEqual([1, 2]));

    await act(async () => first.reject(new ApiError(400, null, "失敗")));
    expect(matrixRefetches()).toBe(0);

    // 他の人の並べ替えが後に保存されていた場合など、応答の順が送った順と異なることがある
    await act(async () =>
      second.resolve([
        { id: 2, name: "一般", sortOrder: 0 },
        { id: 1, name: "管理者", sortOrder: 1 },
      ]),
    );
    await waitFor(() => expect(matrixRefetches()).toBe(1));
    expect(roleIds()).toEqual([2, 1]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: authzKeys.roles(1) });
  });
});

describe("ロールの追加・名前の変更・削除", () => {
  const role = (id: number, name: string): DomainRoleResponse => ({
    id,
    domainId: 1,
    name,
    sortOrder: 2,
    deleted: false,
    deletedAt: null,
    createdAt: "",
    updatedAt: "",
  });
  // biome-ignore lint/suspicious/noExplicitAny: 各 mutation の引数の型は表で決まる
  type AnyMutationHook = () => { mutateAsync: (input: any) => Promise<unknown> };
  const cases: [string, AnyMutationHook, unknown, () => void, string[]][] = [
    [
      "追加",
      () => useCreateRoleMutation(1),
      "新しいロール",
      () => vi.mocked(api.createRoleApi).mockResolvedValue(role(3, "新しいロール")),
      ["管理者", "一般", "新しいロール"],
    ],
    [
      "名前の変更",
      () => useRenameRoleMutation(1),
      { id: 2, name: "利用者" },
      () => vi.mocked(api.renameRoleApi).mockResolvedValue(role(2, "利用者")),
      ["管理者", "利用者"],
    ],
    [
      "削除",
      () => useDeleteRoleMutation(1),
      { id: 2, name: "一般" },
      () => vi.mocked(api.deleteRoleApi).mockResolvedValue(role(2, "一般")),
      ["管理者"],
    ],
  ];

  it.each(cases)(
    "%s の前から取得中だった表の応答で、変更を表から消さない",
    async (_name, useHook, input, mockApi, expectedNames) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      mockApi();
      const queryClient = createTestQueryClient();
      queryClient.setQueryData(authzKeys.matrix(1), matrix);
      // 変更より前にサーバーが読んだ表の取得（画面を開いた直後の取得など）
      const stale = deferred<AuthzMatrixPageResponse>();
      void queryClient
        .fetchQuery({ queryKey: authzKeys.matrix(1), queryFn: () => stale.promise })
        .catch(() => {});
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(useHook, { wrapper });

      await act(() => result.current.mutateAsync(input));
      await act(async () => stale.resolve(matrix));

      expect(
        queryClient
          .getQueryData<AuthzMatrixPageResponse>(authzKeys.matrix(1))
          ?.roles.map((r) => r.name),
      ).toEqual(expectedNames);
    },
  );
});
