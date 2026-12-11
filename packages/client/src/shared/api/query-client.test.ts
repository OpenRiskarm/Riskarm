import { INTERNAL_SERVER_ERROR } from "@riskarm/shared";
import { MutationObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "../components/toast";
import { ApiError, NetworkError } from "./client";
import { createQueryClient, describeError } from "./query-client";

vi.mock("../components/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const run = async (
  mutationFn: (variables: string) => Promise<unknown>,
  meta: Record<string, unknown>,
  variables = "alice",
) => {
  const observer = new MutationObserver(createQueryClient(), { mutationFn, meta });
  await observer.mutate(variables).catch(() => {});
};

describe("createQueryClient の mutation 通知", () => {
  afterEach(() => vi.clearAllMocks());

  it("成功したら meta.successMessage を通知する（関数なら結果と引数から作る）", async () => {
    await run(async () => 3, {
      successMessage: (count: number, name: string) => `${name} を ${count} 件登録しました`,
    });
    expect(toast.success).toHaveBeenCalledWith("alice を 3 件登録しました");
  });

  it("失敗したら何が失敗したかと対処方法を通知し、詳細はコンソールに出す", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new ApiError(
      400,
      { error: "開始日は終了日以前である必要があります" },
      "開始日は終了日以前である必要があります",
    );

    await run(() => Promise.reject(error), { errorMessage: "ドメインの更新に失敗しました" });

    expect(toast.error).toHaveBeenCalledWith("ドメインの更新に失敗しました", {
      description: "開始日は終了日以前である必要があります",
    });
    expect(consoleError).toHaveBeenCalledWith("ドメインの更新に失敗しました", error);
    consoleError.mockRestore();
  });

  it("呼び出し側で扱うステータスコードは通知しない", async () => {
    await run(() => Promise.reject(new ApiError(409, null, "conflict")), {
      errorMessage: "更新に失敗しました",
      handledErrorStatuses: [409],
    });
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("describeError", () => {
  it.each([
    [
      new NetworkError(new TypeError("Failed to fetch")),
      "サーバーに接続できません。ネットワークを確認して再試行してください",
    ],
    [
      new ApiError(503, null, "Service Unavailable"),
      "サーバーでエラーが発生しました。時間をおいて再試行してください",
    ],
    [
      new ApiError(
        503,
        { error: "この環境ではPDF生成は無効です" },
        "この環境ではPDF生成は無効です",
      ),
      "この環境ではPDF生成は無効です",
    ],
    [
      new ApiError(500, { error: INTERNAL_SERVER_ERROR }, INTERNAL_SERVER_ERROR),
      "サーバーでエラーが発生しました。時間をおいて再試行してください",
    ],
    [new ApiError(401, null, "Unauthorized"), "ログインし直してください"],
    [
      new ApiError(403, null, "管理者のみが担当者を変更できます"),
      "管理者のみが担当者を変更できます",
    ],
    [new Error("Finding の復元エラー"), "Finding の復元エラー"],
  ])("%s", (error, expected) => {
    expect(describeError(error)).toBe(expected);
  });
});
