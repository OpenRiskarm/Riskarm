import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "./menu";
import { UiProvider } from "./ui-provider";

describe("Menu", () => {
  it("ダイアログの中では項目をダイアログ内に出し、操作できるようにする", async () => {
    const onSelect = vi.fn();
    render(
      <dialog open aria-label="展開">
        <Menu>
          <MenuTrigger asChild>
            <button type="button">操作</button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={onSelect}>削除</MenuItem>
          </MenuContent>
        </Menu>
      </dialog>,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: "操作" }), { button: 0 });
    const item = await screen.findByRole("menuitem", { name: "削除" });
    expect(screen.getByRole("dialog", { name: "展開" })).toContainElement(item);
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalled();
  });

  it("押せない理由のあるボタンからは、クリックでもキーボードでも開かない", () => {
    const onOpenChange = vi.fn();
    render(
      <UiProvider>
        <Menu onOpenChange={onOpenChange}>
          <MenuTrigger asChild>
            <Button disabledReason="権限がありません">操作</Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={vi.fn()}>削除</MenuItem>
          </MenuContent>
        </Menu>
      </UiProvider>,
    );
    const trigger = screen.getByRole("button", { name: "操作" });

    fireEvent.pointerDown(trigger, { button: 0 });
    fireEvent.keyDown(trigger, { key: "Enter" });
    // jsdom では開いた直後に閉じるので、表示の有無では判定できない
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
