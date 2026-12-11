// @vitest-environment jsdom
import { act, fireEvent, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithUi } from "../../test/test-utils";
import { digitShortcutHints, type GridPosition, useGridNavigation } from "./use-grid-navigation";

const COL_KEYS = [0, 1, 2];

interface GridProps {
  onActivate?: (position: GridPosition) => void;
  onDigit?: (position: GridPosition) => void;
  onFocusLost?: (reason: "moved" | "emptied") => void;
  /** 行の id。セルの文字は「行 id-列番号」 */
  rows?: string[];
  onRender?: () => void;
  /** false なら行を出さない（行と列の id は変えずに、取得のエラーの表示に置き換えたときと同じ） */
  showRows?: boolean;
}

const DEFAULT_ROWS = ["0", "1"];

const Grid: React.FC<GridProps> = ({
  onActivate = vi.fn(),
  onDigit = vi.fn(),
  onFocusLost,
  rows = DEFAULT_ROWS,
  onRender,
  showRows = true,
}) => {
  onRender?.();
  const grid = useGridNavigation({
    rowKeys: rows,
    colKeys: COL_KEYS,
    activateLabel: "パネルを開く",
    onActivate,
    shortcuts: [
      { code: "Digit1", shift: true, keys: "Shift+1", label: "設定", run: onDigit },
      { code: "Digit2", keys: "2", label: "別の設定", run: onDigit },
    ],
    onFocusLost,
  });
  return (
    <table {...grid.gridProps}>
      <tbody>
        {(showRows ? rows : []).map((id, row) => (
          <tr key={id}>
            {COL_KEYS.map((col) => (
              <td key={col} {...grid.getCellProps(row, col)}>
                {`${id}-${col}`}
                {id === "1" && col === 1 && <input aria-label="入力" />}
                {id === "0" && col === 2 && <button type="button">操作</button>}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

const cell = (text: string) => screen.getByText(text);

describe("useGridNavigation", () => {
  it("矢印・Home・End で移動し、フォーカスのあるセルだけを Tab で入れる位置にする", () => {
    renderWithUi(<Grid />);
    expect(cell("0-0")).toHaveAttribute("tabindex", "0");
    expect(cell("0-1")).toHaveAttribute("tabindex", "-1");

    cell("0-0").focus();
    fireEvent.keyDown(cell("0-0"), { key: "ArrowRight" });
    expect(cell("0-1")).toHaveFocus();
    fireEvent.keyDown(cell("0-1"), { key: "ArrowDown" });
    expect(cell("1-1")).toHaveFocus();
    expect(cell("1-1")).toHaveAttribute("tabindex", "0");
    expect(cell("0-0")).toHaveAttribute("tabindex", "-1");
    // 端より先へは進まない
    fireEvent.keyDown(cell("1-1"), { key: "ArrowDown" });
    expect(cell("1-1")).toHaveFocus();
    fireEvent.keyDown(cell("1-1"), { key: "End" });
    expect(cell("1-2")).toHaveFocus();
    fireEvent.keyDown(cell("1-2"), { key: "Home" });
    expect(cell("1-0")).toHaveFocus();
    fireEvent.keyDown(cell("1-0"), { key: "Home", ctrlKey: true });
    expect(cell("0-0")).toHaveFocus();
  });

  it("Enter とショートカットはフォーカスのあるセルの位置で呼び、入れ子の部品の中では反応しない", () => {
    const onActivate = vi.fn();
    const onDigit = vi.fn();
    renderWithUi(<Grid onActivate={onActivate} onDigit={onDigit} />);

    fireEvent.keyDown(cell("0-2"), { key: "Enter" });
    expect(onActivate).toHaveBeenCalledWith({ row: 0, col: 2 });
    // キー配列によって key は変わるので code で判定する
    fireEvent.keyDown(cell("1-0"), { key: "!", code: "Digit1", shiftKey: true });
    expect(onDigit).toHaveBeenCalledWith({ row: 1, col: 0 });
    fireEvent.keyDown(cell("1-0"), { key: "1", code: "Digit1" });
    expect(onDigit).toHaveBeenCalledTimes(1);
    // テンキーの数字も同じキーとして扱うが、Shift で End などになったキーは数字として扱わない
    fireEvent.keyDown(cell("1-0"), { key: "2", code: "Numpad2" });
    expect(onDigit).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(cell("1-0"), { key: "ArrowDown", code: "Numpad2", shiftKey: true });
    expect(onDigit).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(screen.getByRole("button", { name: "操作" }), { key: "Enter" });
    const input = screen.getByRole("textbox", { name: "入力" });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "ArrowLeft" });
    fireEvent.keyDown(input, { key: "2", code: "Digit2" });
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onDigit).toHaveBeenCalledTimes(2);
  });

  it("行の並びが変わっても同じキーのセルにフォーカスを保つ", () => {
    const onFocusLost = vi.fn();
    const { rerender } = renderWithUi(<Grid onFocusLost={onFocusLost} rows={["0", "1"]} />);
    cell("1-2").focus();
    rerender(<Grid onFocusLost={onFocusLost} rows={["1"]} />);
    expect(cell("1-2")).toHaveFocus();
    expect(cell("1-2")).toHaveAttribute("tabindex", "0");
    expect(onFocusLost).not.toHaveBeenCalled();
  });

  it("Tab で入るセルに戻っただけなら描き直さない", () => {
    const onRender = vi.fn();
    renderWithUi(<Grid onRender={onRender} />);
    act(() => cell("0-1").focus());
    const renders = onRender.mock.calls.length;

    act(() => {
      cell("0-1").blur();
      cell("0-1").focus();
    });
    expect(onRender).toHaveBeenCalledTimes(renders);
    act(() => cell("1-1").focus());
    expect(onRender).toHaveBeenCalledTimes(renders + 1);
  });

  it("行と列の id を変えずにセルが消えて戻ったときも、同じセルへフォーカスを戻す", () => {
    const { rerender } = renderWithUi(<Grid />);
    cell("1-2").focus();
    rerender(<Grid showRows={false} />);
    rerender(<Grid />);
    expect(cell("1-2")).toHaveFocus();
  });

  it("並びが変わった後にフォーカスしていたセルが消えたら、今の位置の近くのセルへ移す", () => {
    const { rerender } = renderWithUi(<Grid rows={["0", "1", "2"]} />);
    act(() => cell("2-1").focus());
    rerender(<Grid rows={["2", "0", "1"]} />);
    rerender(<Grid rows={["0", "1"]} />);
    expect(cell("0-1")).toHaveFocus();
  });

  it("セルが消えた後にユーザーが表の外へフォーカスを移したら、描き直してもフォーカスを戻さない", () => {
    const outside = (rows: boolean) => (
      <>
        <button type="button">表の外</button>
        <Grid showRows={rows} />
      </>
    );
    const { rerender } = renderWithUi(outside(true));
    act(() => cell("1-2").focus());
    rerender(outside(false));
    act(() => {
      screen.getByRole("button", { name: "表の外" }).focus();
      screen.getByRole("button", { name: "表の外" }).blur();
    });
    rerender(outside(true));
    expect(document.body).toHaveFocus();
  });

  it("フォーカスしていたセルが消えたら隣へ移して知らせ、グリッドが空になったら呼び出し側に任せる", () => {
    const onFocusLost = vi.fn();
    const { rerender } = renderWithUi(<Grid onFocusLost={onFocusLost} rows={["0", "1"]} />);
    cell("1-2").focus();
    rerender(<Grid onFocusLost={onFocusLost} rows={["0"]} />);
    expect(cell("0-2")).toHaveFocus();
    expect(onFocusLost).toHaveBeenLastCalledWith("moved");

    rerender(<Grid onFocusLost={onFocusLost} rows={[]} />);
    expect(onFocusLost).toHaveBeenLastCalledWith("emptied");
  });

  it("グリッドの外を押してフォーカスが外れた後は、描き直してもフォーカスを戻さない", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = renderWithUi(<Grid rows={["0", "1"]} />);
      cell("0-0").focus();
      act(() => {
        cell("0-0").blur();
        vi.runAllTimers();
      });
      rerender(<Grid rows={["1"]} />);
      expect(document.body).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("セルが消えた後にフォーカスの移らない所を押したら、描き直してもフォーカスを戻さない", () => {
    const { rerender } = renderWithUi(<Grid />);
    act(() => cell("1-2").focus());
    rerender(<Grid showRows={false} />);
    fireEvent.pointerDown(document.body);
    rerender(<Grid />);
    expect(document.body).toHaveFocus();
  });

  it("フォーカスがセルに残る表の外の押下（スクロールバーなど）の後も、消えたセルの隣へ戻す", () => {
    const { rerender } = renderWithUi(<Grid rows={["0", "1"]} />);
    act(() => cell("1-2").focus());
    fireEvent.pointerDown(document.body);
    rerender(<Grid rows={["0"]} />);
    expect(cell("0-2")).toHaveFocus();
  });

  it("ヒント行には Enter の名前と要約を出す", () => {
    const { result } = renderHook(() =>
      useGridNavigation({
        rowKeys: [0],
        colKeys: [0],
        activateLabel: "パネルで開く",
        onActivate: vi.fn(),
        hintShortcuts: digitShortcutHints({ label: "結果", count: 3 }, { label: "期待", count: 2 }),
      }),
    );
    expect(result.current.hintItems).toEqual([
      { keys: "← ↑ → ↓", label: "セルを移動" },
      { keys: "Enter", label: "パネルで開く" },
      { keys: "1–3", label: "結果" },
      { keys: "Shift+1–2", label: "期待" },
    ]);
  });
});
