import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useListSelection } from "./use-list-selection";

type Row = { id: number; locked: boolean };

describe("useListSelection", () => {
  it("取り直しで選べなくなった行は選択から外し、後で選べるようになっても選んだ状態に戻さない", () => {
    const { result, rerender } = renderHook(
      ({ items }: { items: Row[] }) =>
        useListSelection({
          key: "list",
          items,
          getId: (row) => row.id,
          getSelectBlockedReason: (row) => (row.locked ? "選べない" : undefined),
          panelOpen: false,
          announce: () => {},
        }),
      {
        initialProps: {
          items: [
            { id: 1, locked: false },
            { id: 2, locked: false },
          ],
        },
      },
    );
    act(() => result.current.setRowSelection({ 1: true, 2: true }));

    rerender({
      items: [
        { id: 1, locked: false },
        { id: 2, locked: true },
      ],
    });
    expect(result.current.rowSelection).toEqual({ 1: true });

    rerender({
      items: [
        { id: 1, locked: false },
        { id: 2, locked: false },
      ],
    });
    expect(result.current.rowSelection).toEqual({ 1: true });
    expect(result.current.selectedItems.map((row) => row.id)).toEqual([1]);
  });
});
