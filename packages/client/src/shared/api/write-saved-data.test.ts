import { describe, expect, it, vi } from "vitest";
import { createTestQueryClient } from "../../test/test-utils";
import { writeSavedData } from "./write-saved-data";

const KEY = ["items", "detail", 1];

describe("writeSavedData", () => {
  it("保存の前から取得中だった応答で、保存した内容を上書きせず、保存の後に取り直す", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(KEY, "保存前");
    let resolveStale!: (value: string) => void;
    void queryClient
      .fetchQuery({
        queryKey: KEY,
        queryFn: () =>
          new Promise<string>((resolve) => {
            resolveStale = resolve;
          }),
      })
      .catch(() => {});
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    await writeSavedData(queryClient, KEY, "保存後");
    resolveStale("保存前");
    await Promise.resolve();

    expect(queryClient.getQueryData(KEY)).toBe("保存後");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: KEY, exact: true });
  });

  it("取得中でなければ書くだけで、取り直さない", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(KEY, "保存前");
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    await writeSavedData(queryClient, KEY, (old?: string) => `${old}→保存後`);

    expect(queryClient.getQueryData(KEY)).toBe("保存前→保存後");
    expect(invalidate).not.toHaveBeenCalled();
  });
});
