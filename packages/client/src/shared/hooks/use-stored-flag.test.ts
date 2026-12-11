// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useStoredFlag } from "./use-stored-flag";

describe("useStoredFlag", () => {
  beforeEach(() => localStorage.clear());

  it("保存が無いか読めない値なら既定値で始める", () => {
    expect(renderHook(() => useStoredFlag("flag", true)).result.current[0]).toBe(true);
    localStorage.setItem("flag", "壊れた値");
    expect(renderHook(() => useStoredFlag("flag", false)).result.current[0]).toBe(false);
  });

  it("保存した値で始め、変えた値を保存する", () => {
    localStorage.setItem("flag", "false");
    const { result } = renderHook(() => useStoredFlag("flag", true));
    expect(result.current[0]).toBe(false);

    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    expect(localStorage.getItem("flag")).toBe("true");
  });
});
