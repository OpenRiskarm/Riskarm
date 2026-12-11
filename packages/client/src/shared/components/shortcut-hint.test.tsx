// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithUi } from "../../test/test-utils";
import { ShortcutHint } from "./shortcut-hint";

const SHORTCUTS = [
  { keys: "← ↑ → ↓", label: "セルを移動" },
  { keys: "Enter", label: "パネルで開く" },
  { keys: "Shift+1", label: "進捗を「完了」にする" },
];

// useGridNavigation の getCellProps が返すものと同じ、フォーカスできる表のセルの属性
const GRID_CELL = { tabIndex: 0, "data-grid-cell": "0:0" };

const renderHint = () =>
  renderWithUi(
    <>
      <input aria-label="入力" />
      <div {...GRID_CELL}>セル</div>
      <ShortcutHint featured={SHORTCUTS.slice(0, 2)} shortcuts={SHORTCUTS} />
    </>,
  );

describe("ShortcutHint", () => {
  it("? で、この画面のキーと全体のキーを節に分けた一覧を開く", async () => {
    renderHint();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "?" });
    const dialog = await screen.findByRole("dialog", { name: "キーボード操作" });
    const screenSection = within(dialog).getByRole("region", { name: "この画面" });
    expect(screenSection).toHaveTextContent("Shift+1");
    expect(screenSection).toHaveTextContent("進捗を「完了」にする");
    expect(screenSection).toHaveTextContent("この一覧を開く");
    const globalSection = within(dialog).getByRole("region", { name: "全体" });
    for (const keys of ["Esc", "Alt+T", "Ctrl+B"]) {
      expect(within(globalSection).getAllByText(keys).length).toBeGreaterThan(0);
    }
  });

  it("開くと見出しにフォーカスを置き、一覧の先頭から読める", async () => {
    renderHint();
    fireEvent.click(screen.getByRole("button", { name: /すべてのキー操作/ }));
    const dialog = await screen.findByRole("dialog", { name: "キーボード操作" });
    expect(within(dialog).getByRole("heading", { name: "キーボード操作" })).toHaveFocus();
  });

  it("入力欄での ? では開かない", () => {
    renderHint();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "入力" }), { key: "?" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("? で開いて Esc で閉じると、? を押したセルへフォーカスを戻す（開いたまま ? を押しても）", async () => {
    renderHint();
    const cell = screen.getByText("セル");
    cell.focus();
    fireEvent.keyDown(cell, { key: "?" });
    const dialog = await screen.findByRole("dialog", { name: "キーボード操作" });
    within(dialog).getByRole("button", { name: "閉じる" }).focus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "?" });
    // jsdom は Esc で cancel を出さないので、ブラウザと同じ cancel を直接送る
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(cell).toHaveFocus();
  });

  it("ボタンで開いて閉じるボタンで閉じると、ボタンへフォーカスを戻す", async () => {
    renderHint();
    const trigger = screen.getByRole("button", { name: /すべてのキー操作/ });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "キーボード操作" });
    fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("別の dialog やメニューの中での ? では開かず、自分と同じ dialog の中では開く", async () => {
    renderWithUi(
      <>
        <dialog open aria-label="別のダイアログ">
          <div {...GRID_CELL}>ダイアログの中</div>
        </dialog>
        <div role="menu">
          <div role="menuitem" tabIndex={-1}>
            メニューの項目
          </div>
        </div>
        <dialog open aria-label="表のダイアログ">
          <div {...GRID_CELL}>表のセル</div>
          <ShortcutHint featured={SHORTCUTS.slice(0, 2)} shortcuts={SHORTCUTS} />
        </dialog>
      </>,
    );
    fireEvent.keyDown(screen.getByText("ダイアログの中"), { key: "?" });
    fireEvent.keyDown(screen.getByRole("menuitem"), { key: "?" });
    expect(screen.queryByRole("dialog", { name: "キーボード操作" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByText("表のセル"), { key: "?" });
    expect(await screen.findByRole("dialog", { name: "キーボード操作" })).toBeInTheDocument();
  });
});
