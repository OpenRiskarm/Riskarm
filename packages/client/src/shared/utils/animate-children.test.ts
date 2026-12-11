import { describe, expect, it } from "vitest";
import { animateChildren } from "./animate-children";

const flushMutations = () => new Promise((resolve) => setTimeout(resolve));

describe("animateChildren", () => {
  it("取り除いた子を inert にして読み上げの属性を外し、並べ替えで動いた子の属性は残す", async () => {
    const parent = document.createElement("div");
    parent.innerHTML = `
      <div id="removed" role="alert"><p aria-live="polite"></p></div>
      <div id="moved"><p role="alert"></p></div>
      <div id="kept"></div>`;
    document.body.append(parent);
    const stop = animateChildren(parent);

    const removed = parent.querySelector("#removed") as HTMLElement;
    const moved = parent.querySelector("#moved") as HTMLElement;
    removed.remove();
    parent.append(moved);
    await flushMutations();

    expect(removed).toHaveAttribute("inert");
    expect(removed).not.toHaveAttribute("role");
    expect(removed.querySelector("p")).not.toHaveAttribute("aria-live");
    expect(moved).not.toHaveAttribute("inert");
    expect(moved.querySelector("p")).toHaveAttribute("role", "alert");
    stop?.();
    parent.remove();
  });

  it("止めるときに、縮める途中で入れ直した子を取り除く", async () => {
    const parent = document.createElement("div");
    parent.innerHTML = `<div id="leaving"></div><div id="kept"></div>`;
    document.body.append(parent);
    const stop = animateChildren(parent);
    const leaving = parent.querySelector("#leaving") as HTMLElement;
    leaving.remove();
    await flushMutations();
    // auto-animate が縮めるために入れ直した状態
    parent.prepend(leaving);

    stop?.();

    expect(leaving.isConnected).toBe(false);
    expect(parent.querySelector("#kept")).not.toBeNull();
    parent.remove();
  });
});
