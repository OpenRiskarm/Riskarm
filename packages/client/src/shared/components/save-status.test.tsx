import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVE_STATUS_VISIBLE_MS, useSaveStatus } from "./save-status";

let markSaved: () => void;

const Harness: React.FC = () => {
  const status = useSaveStatus();
  markSaved = status.markSaved;
  return status.element;
};

describe("useSaveStatus", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("保存を知らせると一定時間だけ表示し、続けて保存すると表示を延ばす", () => {
    render(<Harness />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("");

    act(() => markSaved());
    expect(status).toHaveTextContent("保存しました");

    act(() => vi.advanceTimersByTime(SAVE_STATUS_VISIBLE_MS - 1));
    act(() => markSaved());
    act(() => vi.advanceTimersByTime(SAVE_STATUS_VISIBLE_MS - 1));
    expect(status).toHaveTextContent("保存しました");

    act(() => vi.advanceTimersByTime(1));
    expect(status).toHaveTextContent("");
  });
});
