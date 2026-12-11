// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import html from "../../../index.html?raw";
import { setTheme, useTheme } from "./use-theme";

const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

function runInitialThemeScript(prefersLight: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches: prefersLight });
  new Function(inlineScript)();
}

describe("テーマ", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it.each([
    [true, "light"],
    [false, "dark"],
  ])("保存値がなければ OS 設定（ライト=%s）に合わせる", (prefersLight, expected) => {
    runInitialThemeScript(prefersLight);

    expect(window.matchMedia).toHaveBeenCalledWith("(prefers-color-scheme: light)");
    expect(document.documentElement.dataset.theme).toBe(expected);
  });

  it("切り替えたテーマを保存し、次回は OS 設定より優先する", () => {
    runInitialThemeScript(false);
    const { result } = renderHook(() => useTheme());
    expect(result.current).toBe("dark");

    act(() => setTheme("light"));

    expect(result.current).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    delete document.documentElement.dataset.theme;
    runInitialThemeScript(false);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("不正な保存値は無視する", () => {
    localStorage.setItem("riskarm:theme", "sepia");

    runInitialThemeScript(true);

    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
