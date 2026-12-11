import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SegmentedControl } from "./segmented-control";

const OPTIONS = [
  { value: "active", label: "有効" },
  { value: "deleted", label: "削除済み" },
] as const;

const renderControl = () => {
  const onChange = vi.fn();
  render(
    <SegmentedControl aria-label="表示" value="active" options={OPTIONS} onChange={onChange} />,
  );
  return onChange;
};

describe("SegmentedControl", () => {
  it("選ばれていない項目を押すとその値で onChange を呼ぶ", () => {
    const onChange = renderControl();
    fireEvent.click(screen.getByRole("radio", { name: "削除済み" }));
    expect(onChange).toHaveBeenCalledWith("deleted");
  });

  it("選択中の項目をもう一度押しても onChange を呼ばない", () => {
    const onChange = renderControl();
    fireEvent.click(screen.getByRole("radio", { name: "有効", checked: true }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("矢印キーはフォーカスを移すだけで onChange を呼ばない", async () => {
    const onChange = renderControl();
    const selected = screen.getByRole("radio", { name: "有効" });
    selected.focus();
    fireEvent.keyDown(selected, { key: "ArrowRight" });
    // Radix はフォーカスの移動を setTimeout で行う
    await waitFor(() => expect(screen.getByRole("radio", { name: "削除済み" })).toHaveFocus());
    expect(onChange).not.toHaveBeenCalled();
  });
});
