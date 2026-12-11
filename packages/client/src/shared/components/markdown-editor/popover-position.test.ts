import type React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { hidePopoverUntilPlaced, placePopoverBelowTrigger } from "./popover-position";

function setup(triggerRect: Partial<DOMRect>, popoverSize: { width: number; height: number }) {
  const trigger = document.createElement("button");
  trigger.setAttribute("popovertarget", "p");
  trigger.getBoundingClientRect = () => ({ left: 0, top: 0, bottom: 0, ...triggerRect }) as DOMRect;
  const popover = document.createElement("div");
  popover.id = "p";
  Object.defineProperty(popover, "offsetWidth", { value: popoverSize.width });
  Object.defineProperty(popover, "offsetHeight", { value: popoverSize.height });
  document.body.append(trigger, popover);
  placePopoverBelowTrigger({
    newState: "open",
    currentTarget: popover,
  } as unknown as React.ToggleEvent<HTMLElement>);
  return popover;
}

describe("hidePopoverUntilPlaced", () => {
  it("開く直前は見えなくし、位置を決めたら表示する（中央に一瞬出ない）", () => {
    const popover = document.createElement("div");
    hidePopoverUntilPlaced({
      newState: "open",
      currentTarget: popover,
    } as unknown as React.ToggleEvent<HTMLElement>);
    expect(popover.style.visibility).toBe("hidden");
    placePopoverBelowTrigger({
      newState: "open",
      currentTarget: popover,
    } as unknown as React.ToggleEvent<HTMLElement>);
    expect(popover.style.visibility).toBe("");
  });
});

describe("placePopoverBelowTrigger", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("起動ボタンの直下に置く", () => {
    const popover = setup({ left: 100, top: 80, bottom: 100 }, { width: 200, height: 100 });
    expect(popover.style.top).toBe("104px");
    expect(popover.style.left).toBe("100px");
  });

  it("画面下端に収まらなければボタンの上に出す", () => {
    const popover = setup(
      { left: 100, top: window.innerHeight - 40, bottom: window.innerHeight - 20 },
      { width: 200, height: 300 },
    );
    expect(popover.style.top).toBe(`${window.innerHeight - 40 - 4 - 300}px`);
  });

  it("画面右端からはみ出す場合は左へ寄せる", () => {
    const popover = setup(
      { left: window.innerWidth - 50, top: 0, bottom: 20 },
      { width: 200, height: 50 },
    );
    expect(popover.style.left).toBe(`${window.innerWidth - 200 - 8}px`);
  });
});
