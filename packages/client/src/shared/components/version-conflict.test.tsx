// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { useVersionConflict } from "./version-conflict";

interface Item {
  version: number;
}
type Options = Parameters<typeof useVersionConflict<Item>>[0];

const latest: Item = { version: 4 };
const versionConflict = () => new ApiError(409, { code: "version" }, "競合");

function renderVersionConflict(options: Partial<Options> = {}, current: Item = { version: 3 }) {
  const reload = vi.fn(async () => latest);
  const applyLatest = vi.fn();
  const hook = renderHook(
    ({ current }: { current: Item }) =>
      useVersionConflict<Item>({
        current,
        reload,
        applyLatest,
        subject: "項目",
        isVersionConflict: (error) => (error.data as { code?: string }).code === "version",
        ...options,
      }),
    { initialProps: { current } },
  );
  return { ...hook, reload, applyLatest };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useVersionConflict", () => {
  it("version の競合ではない 409 は取り直さず、呼び出し側に任せる", async () => {
    const { result, reload } = renderVersionConflict();

    let handled: boolean | undefined;
    await act(async () => {
      handled = await result.current.showConflict(new ApiError(409, { code: "duplicate" }, "重複"));
    });

    expect(handled).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(result.current.notice).toBeNull();
  });

  it("version の競合は取り直し、送る version を最新にする", async () => {
    const { result } = renderVersionConflict();

    let handled: boolean | undefined;
    await act(async () => {
      handled = await result.current.showConflict(versionConflict());
    });

    expect(handled).toBe(true);
    expect(result.current.baseVersion).toBe(4);
    expect(result.current.overwriting).toBe(true);
  });

  it("知らせの間にキャッシュがさらに新しくなったら、「最新の内容を読み込む」はキャッシュの内容を読み込む", async () => {
    const { result, rerender, applyLatest } = renderVersionConflict();
    await act(async () => {
      await result.current.showConflict(versionConflict());
    });

    const newer: Item = { version: 5 };
    rerender({ current: newer });
    render(result.current.notice);
    fireEvent.click(screen.getByRole("button", { name: "最新の内容を読み込む" }));

    expect(applyLatest).toHaveBeenCalledWith(newer);
    expect(result.current.baseVersion).toBe(5);
    expect(result.current.overwriting).toBe(false);
    expect(result.current.notice).toBeNull();
  });

  it("キャッシュが取り直した内容より古ければ、「最新の内容を読み込む」は取り直した内容を読み込む", async () => {
    const { result, applyLatest } = renderVersionConflict();
    await act(async () => {
      await result.current.showConflict(versionConflict());
    });

    render(result.current.notice);
    fireEvent.click(screen.getByRole("button", { name: "最新の内容を読み込む" }));

    expect(applyLatest).toHaveBeenCalledWith(latest);
    expect(result.current.baseVersion).toBe(4);
  });

  it("取り直せなかったら、理由ともう一度保存すると取得し直すことを知らせる", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("取得に失敗");
    const { result } = renderVersionConflict({
      reload: async () => {
        throw failure;
      },
      messages: { conflict: "競合しました", reloadFailed: "取り直せませんでした" },
    });

    let handled: boolean | undefined;
    await act(async () => {
      handled = await result.current.showConflict(versionConflict());
    });

    expect(handled).toBe(true);
    expect(consoleError).toHaveBeenCalledWith("最新の項目を取得できませんでした", failure);
    expect(result.current.baseVersion).toBe(3);
    expect(result.current.overwriting).toBe(false);
    render(result.current.notice);
    expect(screen.getByRole("alert").textContent).toBe(
      "取り直せませんでした: 取得に失敗。もう一度保存すると取得し直します。",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["取り直せた", (pending: ReturnType<typeof deferred<Item>>) => pending.resolve(latest)],
    [
      "取り直せなかった",
      (pending: ReturnType<typeof deferred<Item>>) => pending.reject(new Error("取得に失敗")),
    ],
  ])("取り直しの間に画面を閉じたら、%s後も知らせを出さない", async (_, settle) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const pending = deferred<Item>();
    const { result, unmount, applyLatest } = renderVersionConflict({
      reload: () => pending.promise,
    });
    const { showConflict } = result.current;

    const handled = showConflict(versionConflict());
    unmount();
    settle(pending);

    await expect(handled).resolves.toBe(true);
    expect(result.current.notice).toBeNull();
    expect(result.current.baseVersion).toBe(3);
    expect(applyLatest).not.toHaveBeenCalled();
    // 取り直しの失敗のログだけを出す（アンマウント後の更新の警告を出さない）
    for (const [message] of consoleError.mock.calls) {
      expect(message).toBe("最新の項目を取得できませんでした");
    }
  });

  it("showMessage は取り直しの無い理由を同じ場所に出す", () => {
    const { result } = renderVersionConflict();

    act(() => result.current.showMessage("キーが重複しています"));

    render(result.current.notice);
    expect(screen.getByRole("alert").textContent).toBe("キーが重複しています");
    expect(screen.queryByRole("button")).toBeNull();
    expect(result.current.overwriting).toBe(false);
  });

  it("画面を閉じた後に届いた競合は取り直さず、onConflictAfterUnmount で知らせる", async () => {
    const onConflictAfterUnmount = vi.fn();
    const { result, reload, unmount } = renderVersionConflict({ onConflictAfterUnmount });
    const { showConflict } = result.current;
    unmount();

    await showConflict(versionConflict());

    expect(reload).not.toHaveBeenCalled();
    expect(onConflictAfterUnmount).toHaveBeenCalledTimes(1);
  });
});
