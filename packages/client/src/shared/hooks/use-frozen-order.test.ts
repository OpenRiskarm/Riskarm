import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sortByCountsDesc, useFrozenOrder } from "./use-frozen-order";

describe("sortByCountsDesc", () => {
  it("先の件数から大きい順に比べ、すべて同じなら元の順を保つ", () => {
    // 件数が無い（条件に合わず隠れた）行は 0 件として比べる
    const counts: Record<string, number[]> = { a: [0, 1], b: [1, 0], c: [0, 1], d: [0, 2], e: [] };
    expect(sortByCountsDesc(["e", "a", "b", "c", "d"], (key) => counts[key] ?? [])).toEqual([
      "b",
      "d",
      "a",
      "c",
      "e",
    ]);
  });
});

describe("useFrozenOrder", () => {
  const rows = (...ids: number[]) => ids.map((id) => ({ id }));

  it("key が変わったときだけ sorted に合わせ、違っていれば stale にして refresh で合わせる", () => {
    const { result, rerender } = renderHook(
      ({ items, sorted, key }) => useFrozenOrder(items, sorted, key),
      {
        initialProps: {
          items: rows(1, 2, 3),
          sorted: rows(2, 1, 3) as { id: number }[] | null,
          key: "a",
        },
      },
    );
    const ids = () => result.current.ordered.map((item) => item.id);
    expect(ids()).toEqual([2, 1, 3]);

    // 値が変わって並びが変わっても、key が同じなら動かさない
    rerender({ items: rows(1, 2, 3), sorted: rows(3, 2, 1), key: "a" });
    expect(ids()).toEqual([2, 1, 3]);
    expect(result.current.stale).toBe(true);
    act(() => result.current.refresh());
    expect(ids()).toEqual([3, 2, 1]);
    expect(result.current.stale).toBe(false);

    // 後から増えた行は後ろに置く。key が変わったら合わせ直す
    rerender({ items: rows(4, 1, 2, 3), sorted: rows(3, 2, 1, 4), key: "a" });
    expect(ids()).toEqual([3, 2, 1, 4]);
    rerender({ items: rows(4, 1, 2, 3), sorted: null, key: "b" });
    expect(ids()).toEqual([4, 1, 2, 3]);
    expect(result.current.stale).toBe(false);
  });
});
