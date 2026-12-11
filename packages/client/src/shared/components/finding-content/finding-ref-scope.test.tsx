// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { useContext } from "react";
import { describe, expect, it, vi } from "vitest";
import { createTestQueryClient } from "../../../test/test-utils";
import * as findingOptionsApi from "../../api/finding-options";
import { findingsKeys } from "../../api/query-keys";
import { toast } from "../toast";
import { FindingRefScope, FindingRefScopeContext, findingOptionsQuery } from "./finding-ref-scope";

vi.mock("../../api/finding-options", () => ({ fetchFindingOptionsApi: vi.fn() }));
vi.mock("../toast", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));

describe("FindingRefScope", () => {
  it("候補を取り直せなければ前に読んだ候補を使い、何も読めていなければ失敗を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const queryClient = createTestQueryClient();
    let loadOptions: (() => Promise<unknown>) | undefined;
    const Probe = () => {
      loadOptions = useContext(FindingRefScopeContext)?.loadOptions;
      return null;
    };
    render(
      <QueryClientProvider client={queryClient}>
        <FindingRefScope domainId={1}>
          <Probe />
        </FindingRefScope>
      </QueryClientProvider>,
    );
    const options = [{ id: 2, title: "CSRF", notFound: false }];
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi)
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(options)
      .mockRejectedValueOnce(new Error("down"));

    await expect(loadOptions?.()).rejects.toThrow("down");
    expect(await loadOptions?.()).toEqual(options);
    await queryClient.invalidateQueries({ queryKey: findingsKeys.options(1) });
    expect(await loadOptions?.()).toEqual(options);
    expect(findingOptionsApi.fetchFindingOptionsApi).toHaveBeenCalledTimes(3);
  });

  it("読めないたびに通知し（通知は時間で閉じる）、ドメインが変わったら前のドメインの失敗は知らせない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(toast.error).mockClear();
    const queryClient = createTestQueryClient();
    vi.mocked(findingOptionsApi.fetchFindingOptionsApi).mockRejectedValue(new Error("down"));
    await expect(queryClient.fetchQuery(findingOptionsQuery(2))).rejects.toThrow("down");
    let loadOptions: (() => Promise<unknown>) | undefined;
    const Probe = () => {
      loadOptions = useContext(FindingRefScopeContext)?.loadOptions;
      return null;
    };
    const scope = (domainId: number) => (
      <QueryClientProvider client={queryClient}>
        <FindingRefScope domainId={domainId}>
          <Probe />
        </FindingRefScope>
      </QueryClientProvider>
    );
    const { rerender } = render(scope(1));

    await expect(loadOptions?.()).rejects.toThrow("down");
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    await expect(loadOptions?.()).rejects.toThrow("down");
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));

    rerender(scope(2));
    expect(toast.dismiss).toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(2);
  });
});
