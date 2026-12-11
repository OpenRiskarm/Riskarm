import type React from "react";

const GAP = 4;
const VIEWPORT_MARGIN = 8;

/**
 * `onBeforeToggle` に渡す。toggle イベントは表示後に届くので、位置を決めるまで見えなくして
 * 画面中央に一瞬出るのを防ぐ。
 */
export function hidePopoverUntilPlaced(event: React.ToggleEvent<HTMLElement>): void {
  if (event.newState === "open") event.currentTarget.style.visibility = "hidden";
}

/**
 * Popover API の要素は既定で画面中央に出るので、開いたときに起動ボタンの直下へ動かす。
 * `onToggle` に渡して使う。下に収まらなければ上へ、右端からはみ出すなら左へ寄せる。
 */
export function placePopoverBelowTrigger(event: React.ToggleEvent<HTMLElement>): void {
  if (event.newState !== "open") return;
  const popover = event.currentTarget;
  const trigger = document.querySelector<HTMLElement>(
    `[popovertarget="${CSS.escape(popover.id)}"]`,
  );
  if (trigger) {
    const rect = trigger.getBoundingClientRect();
    const fitsBelow = rect.bottom + GAP + popover.offsetHeight <= window.innerHeight;
    const top = fitsBelow
      ? rect.bottom + GAP
      : Math.max(VIEWPORT_MARGIN, rect.top - GAP - popover.offsetHeight);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - popover.offsetWidth - VIEWPORT_MARGIN),
    );
    popover.style.inset = "auto";
    popover.style.margin = "0";
    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
  }
  popover.style.visibility = "";
}
