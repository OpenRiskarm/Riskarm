// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { Copy, Pencil, Trash2 } from "lucide-react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { renderWithUi } from "../../test/test-utils";
import { RowActionsMenu } from "./row-actions-menu";

describe("RowActionsMenu", () => {
  it("disabled の項目では onSelect を呼ばない", async () => {
    const onCopy = vi.fn();
    const onDelete = vi.fn();
    renderWithUi(
      <RowActionsMenu
        items={[
          { label: "複製", icon: Copy, onSelect: onCopy },
          { label: "削除", icon: Trash2, onSelect: onDelete, danger: true, disabled: true },
        ]}
      />,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: "その他の操作" }), { button: 0 });
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "複製" }));
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it("to を持つ項目は移動先のリンクにする", async () => {
    renderWithUi(
      <MemoryRouter>
        <RowActionsMenu items={[{ label: "編集", icon: Pencil, to: "/domains/1/edit" }]} />
      </MemoryRouter>,
    );

    const trigger = screen.getByRole("button", { name: "その他の操作" });
    // jsdom は文書からの最初のフォーカス移動で window の blur を出し、Radix のメニューが閉じる
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    const item = await screen.findByRole("menuitem", { name: "編集" });
    expect(item).toHaveAttribute("href", "/domains/1/edit");
  });

  it("実行中の項目があるあいだは、ボタンを処理中にして開かせない", () => {
    renderWithUi(
      <RowActionsMenu
        items={[{ label: "削除", icon: Trash2, onSelect: vi.fn(), danger: true, pending: true }]}
      />,
    );

    const trigger = screen.getByRole("button", { name: "その他の操作" });
    expect(trigger).toHaveAttribute("aria-busy", "true");
    fireEvent.pointerDown(trigger, { button: 0 });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
