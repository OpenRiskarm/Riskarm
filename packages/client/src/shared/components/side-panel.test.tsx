import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { answerConfirm } from "../../test/test-utils";
import { PanelLink } from "./panel-link";
import {
  leavePanel,
  PanelFooter,
  type PanelSiblings,
  panelSiblings,
  SidePanel,
  usePanelAutoFocus,
  useReportUnsavedChanges,
} from "./side-panel";
import { UiProvider } from "./ui-provider";

describe("SidePanel", () => {
  it("見出しを名前に持ち、閉じるボタンと Esc で閉じる", () => {
    const onClose = vi.fn();
    render(
      <UiProvider>
        <SidePanel title="GET /users" onClose={onClose}>
          本文
        </SidePanel>
      </UiProvider>,
    );

    expect(screen.getByRole("complementary", { name: "GET /users" })).toHaveTextContent("本文");
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("閉じると開く前にフォーカスしていた要素へ戻す", () => {
    const Harness = () => {
      const [open, setOpen] = useState(false);
      return (
        <UiProvider>
          <button type="button" onClick={() => setOpen(true)}>
            開く
          </button>
          {open && (
            <SidePanel title="GET /users" onClose={() => setOpen(false)}>
              本文
            </SidePanel>
          )}
        </UiProvider>
      );
    };
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "開く" });
    opener.focus();
    fireEvent.click(opener);
    screen.getByRole("button", { name: "閉じる" }).focus();

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(opener).toHaveFocus();
  });

  it("閉じる前にユーザーがパネルの外へ移したフォーカスは動かさない", () => {
    const { rerender } = render(
      <UiProvider>
        <button type="button">行1</button>
        <button type="button">行2</button>
        <SidePanel title="GET /users" onClose={vi.fn()}>
          本文
        </SidePanel>
      </UiProvider>,
    );
    screen.getByRole("button", { name: "行2" }).focus();

    rerender(
      <UiProvider>
        <button type="button">行1</button>
        <button type="button">行2</button>
      </UiProvider>,
    );
    expect(screen.getByRole("button", { name: "行2" })).toHaveFocus();
  });

  it("StrictMode でもパネル内の autoFocus を保つ", () => {
    render(
      <StrictMode>
        <UiProvider>
          <SidePanel title="GET /users" onClose={vi.fn()}>
            {/* biome-ignore lint/a11y/noAutofocus: autoFocus が保たれることの確認 */}
            <input aria-label="メモ" autoFocus />
          </SidePanel>
        </UiProvider>
      </StrictMode>,
    );
    expect(screen.getByRole("textbox", { name: "メモ" })).toHaveFocus();
  });

  it("モーダルが開いている間の Esc はモーダル側に任せる", () => {
    const onClose = vi.fn();
    render(
      <UiProvider>
        <SidePanel title="GET /users" onClose={onClose}>
          本文
        </SidePanel>
        <dialog open aria-label="確認" />
      </UiProvider>,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("パネルの外の入力欄の Esc では閉じず、パネルの中の入力欄の Esc では閉じる", () => {
    const onClose = vi.fn();
    render(
      <UiProvider>
        <input aria-label="外の欄" />
        <SidePanel title="プレビュー" onClose={onClose}>
          <input aria-label="中の欄" />
        </SidePanel>
      </UiProvider>,
    );
    fireEvent.keyDown(screen.getByLabelText("外の欄"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText("中の欄"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("IME の変換中の Esc では閉じない", () => {
    const onClose = vi.fn();
    render(
      <UiProvider>
        <SidePanel title="メモ" onClose={onClose}>
          本文
        </SidePanel>
      </UiProvider>,
    );
    fireEvent.keyDown(document, { key: "Escape", isComposing: true });
    fireEvent.keyDown(document, { key: "Escape", keyCode: 229 });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("開く前の要素が無くなっていれば、returnFocusTo の要素へフォーカスを戻す", () => {
    const { rerender } = render(
      <UiProvider>
        <button type="button">セル</button>
        <SidePanel title="項目" onClose={vi.fn()} returnFocusTo={() => screen.getByText("セル")}>
          本文
        </SidePanel>
      </UiProvider>,
    );
    rerender(
      <UiProvider>
        <button type="button">セル</button>
      </UiProvider>,
    );
    expect(screen.getByRole("button", { name: "セル" })).toHaveFocus();
  });

  it("returnFocusTo が要素を返せば、開く前の要素より優先してそこへ戻す", () => {
    const Harness = ({ open }: { open: boolean }) => (
      <UiProvider>
        <button type="button">最初のセル</button>
        <button type="button">最後のセル</button>
        {open && (
          <SidePanel
            title="項目"
            onClose={vi.fn()}
            returnFocusTo={() => screen.getByRole("button", { name: "最後のセル" })}
          >
            本文
          </SidePanel>
        )}
      </UiProvider>
    );
    const { rerender } = render(<Harness open={false} />);
    screen.getByRole("button", { name: "最初のセル" }).focus();
    rerender(<Harness open />);
    screen.getByRole("button", { name: "閉じる" }).focus();
    rerender(<Harness open={false} />);
    expect(screen.getByRole("button", { name: "最後のセル" })).toHaveFocus();
  });

  describe("前後の項目", () => {
    const DirtyForm = () => {
      useReportUnsavedChanges(true);
      return <button type="button">パラメータを追加</button>;
    };
    const AutoFocusState = () => <p>{usePanelAutoFocus() ? "初めて開いた" : "移った後"}</p>;
    const Harness = ({ siblings }: { siblings: PanelSiblings }) => {
      return (
        <MemoryRouter>
          <UiProvider>
            <SidePanel title="項目" onClose={vi.fn()} siblings={siblings} pageTo="/items/1">
              <AutoFocusState />
              <input aria-label="メモ" />
              <textarea aria-label="説明" />
              <div role="radiogroup" aria-label="結果">
                <input type="radio" aria-label="問題なし" />
              </div>
              <div contentEditable suppressContentEditableWarning data-testid="エディタ" />
              <button type="button">保存</button>
            </SidePanel>
          </UiProvider>
        </MemoryRouter>
      );
    };

    it("J で次、K で前へ移り、ボタンでも移れる", () => {
      const siblings = { previous: vi.fn(), next: vi.fn() };
      render(<Harness siblings={siblings} />);

      fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
      fireEvent.keyDown(document.body, { key: "k", code: "KeyK" });
      fireEvent.click(screen.getByRole("button", { name: "次の項目" }));
      expect(siblings.next).toHaveBeenCalledTimes(2);
      expect(siblings.previous).toHaveBeenCalledTimes(1);
    });

    it("入力欄・radiogroup・エディタにフォーカスがあるときと、修飾キーを押したときは移らない", () => {
      const siblings = { previous: vi.fn(), next: vi.fn() };
      render(<Harness siblings={siblings} />);

      for (const target of [
        screen.getByRole("textbox", { name: "メモ" }),
        screen.getByRole("textbox", { name: "説明" }),
        screen.getByRole("radio", { name: "問題なし" }),
        screen.getByTestId("エディタ"),
      ]) {
        fireEvent.keyDown(target, { key: "j", code: "KeyJ" });
      }
      fireEvent.keyDown(document.body, { key: "J", code: "KeyJ", shiftKey: true });
      fireEvent.keyDown(document.body, { key: "j", code: "KeyJ", ctrlKey: true });
      expect(siblings.next).not.toHaveBeenCalled();

      // ボタンにフォーカスがあるときは移る
      fireEvent.keyDown(screen.getByRole("button", { name: "保存" }), { key: "j", code: "KeyJ" });
      expect(siblings.next).toHaveBeenCalledTimes(1);
    });

    it("メニューにフォーカスがあるときは移らない（文字キーはメニューの項目の検索に使う）", () => {
      const siblings = { previous: vi.fn(), next: vi.fn() };
      render(
        <>
          <div role="menu" aria-label="操作">
            <div role="menuitem" tabIndex={-1}>
              削除
            </div>
          </div>
          <Harness siblings={siblings} />
        </>,
      );
      fireEvent.keyDown(screen.getByRole("menuitem", { name: "削除" }), { key: "j", code: "KeyJ" });
      expect(siblings.next).not.toHaveBeenCalled();
    });

    it("本文にフォーカスがあるときに移ったら、作り直される本文の代わりに見出しへフォーカスを移す", () => {
      const siblings = { previous: vi.fn(), next: vi.fn() };
      render(<Harness siblings={siblings} />);
      const save = screen.getByRole("button", { name: "保存" });
      save.focus();
      fireEvent.keyDown(save, { key: "j", code: "KeyJ" });
      expect(screen.getByRole("heading", { name: "項目" })).toHaveFocus();

      // 「ページで開く」などは次の項目の読み込みの間に消えるので、見出しへ移す
      const pageLink = screen.getByRole("link", { name: "ページで開く" });
      pageLink.focus();
      fireEvent.keyDown(pageLink, { key: "j", code: "KeyJ" });
      expect(screen.getByRole("heading", { name: "項目" })).toHaveFocus();

      // 見出しの前後のボタンは作り直されないので、フォーカスを残す
      const next = screen.getByRole("button", { name: "次の項目" });
      next.focus();
      fireEvent.click(next);
      expect(next).toHaveFocus();
    });

    /** 前後のボタンで移ると、取得の間は名前が無くなる（一覧の URL を変えて別の項目を開く） */
    const MovingPage = ({ label }: { label: string }) => {
      const [shown, setShown] = useState<string | undefined>(label);
      const [loadedLabel, setLoadedLabel] = useState(label);
      if (loadedLabel !== label) {
        setLoadedLabel(label);
        setShown(label);
      }
      return (
        <UiProvider>
          <SidePanel
            title="エンドポイントの編集"
            itemLabel={shown}
            onClose={vi.fn()}
            siblings={{ previous: null, next: () => setShown(undefined) }}
          >
            本文
          </SidePanel>
        </UiProvider>
      );
    };

    it("前後へ移るたびに、移った先の項目の名前を取得できた時点で読み上げる（題名が同じパネルでも）", () => {
      const { rerender } = render(<MovingPage label="GET /a" />);
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
      const next = screen.getByRole("button", { name: "次の項目" });
      fireEvent.click(next);
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
      rerender(<MovingPage label="GET /b" />);
      expect(screen.getByRole("status")).toHaveTextContent("GET /b");
      fireEvent.click(next);
      rerender(<MovingPage label="GET /c" />);
      expect(screen.getByRole("status")).toHaveTextContent("GET /c");
    });

    it("移動していないときは、名前が変わっても読み上げない", () => {
      const { rerender } = render(<MovingPage label="GET /a" />);
      // 保存で名前を変えた
      rerender(<MovingPage label="GET /renamed" />);
      expect(screen.getByRole("status")).toBeEmptyDOMElement();

      fireEvent.click(screen.getByRole("button", { name: "次の項目" }));
      rerender(<MovingPage label="GET /b" />);
      expect(screen.getByRole("status")).toHaveTextContent("GET /b");
      // 移った後に、保存で名前を変えた・表の別の行を開いた
      rerender(<MovingPage label="GET /b2" />);
      rerender(<MovingPage label="GET /x" />);
      expect(screen.getByRole("status")).toHaveTextContent("GET /b");
    });

    it("キーを押し続けたときの繰り返しでは移らない", () => {
      const siblings = { previous: vi.fn(), next: vi.fn() };
      render(<Harness siblings={siblings} />);
      fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
      fireEvent.keyDown(document.body, { key: "j", code: "KeyJ", repeat: true });
      fireEvent.keyDown(document.body, { key: "j", code: "KeyJ", repeat: true });
      expect(siblings.next).toHaveBeenCalledTimes(1);
    });

    it("保存していない入力があるときは、確かめてから移る", async () => {
      const siblings = { previous: null, next: vi.fn() };
      render(
        <MemoryRouter>
          <UiProvider>
            <SidePanel title="項目" onClose={vi.fn()} siblings={siblings}>
              <DirtyForm />
            </SidePanel>
          </UiProvider>
        </MemoryRouter>,
      );
      fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
      await answerConfirm(/保存していない入力/, "cancel");
      expect(siblings.next).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "次の項目" }));
      await answerConfirm(/保存していない入力/, "confirm");
      await waitFor(() => expect(siblings.next).toHaveBeenCalledTimes(1));

      // 本文のボタンから移ったら、確認の後も見出しへフォーカスを移す（本文は作り直される）
      const inner = screen.getByRole("button", { name: "パラメータを追加" });
      inner.focus();
      fireEvent.keyDown(inner, { key: "j", code: "KeyJ" });
      await answerConfirm(/保存していない入力/, "confirm");
      await waitFor(() => expect(siblings.next).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.getByRole("heading", { name: "項目" })).toHaveFocus());
    });

    it("確認で取り消したら、フォーカスを元の要素へ戻す", async () => {
      const siblings = { previous: null, next: vi.fn() };
      render(
        <MemoryRouter>
          <UiProvider>
            <SidePanel title="項目" onClose={vi.fn()} siblings={siblings}>
              <DirtyForm />
            </SidePanel>
          </UiProvider>
        </MemoryRouter>,
      );
      const inner = screen.getByRole("button", { name: "パラメータを追加" });
      inner.focus();
      fireEvent.keyDown(inner, { key: "j", code: "KeyJ" });
      await answerConfirm(/保存していない入力/, "cancel");
      expect(siblings.next).not.toHaveBeenCalled();
      expect(inner).toHaveFocus();
    });

    it("保存していない入力があるときは、Esc・閉じるボタン・下端のキャンセルでも確かめてから閉じ、一覧のリンクへフォーカスを戻す", async () => {
      const onClose = vi.fn();
      const Page = () => {
        const [open, setOpen] = useState(true);
        return (
          <MemoryRouter>
            <UiProvider>
              <a href="/items/1">項目1</a>
              {open && (
                <SidePanel
                  title="項目"
                  onClose={() => {
                    onClose();
                    setOpen(false);
                  }}
                  returnFocusTo={() => screen.getByRole("link", { name: "項目1" })}
                >
                  <DirtyForm />
                  <PanelFooter>
                    <button type="submit">保存</button>
                  </PanelFooter>
                </SidePanel>
              )}
            </UiProvider>
          </MemoryRouter>
        );
      };
      render(<Page />);
      fireEvent.keyDown(document.body, { key: "Escape" });
      await answerConfirm(/保存していない入力/, "cancel");
      fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
      await answerConfirm(/保存していない入力/, "cancel");
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
      await answerConfirm(/保存していない入力/, "confirm");
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(screen.getByRole("link", { name: "項目1" })).toHaveFocus();
    });

    it("保存していない入力があるときは、一覧のリンクと leavePanel で別の項目を開く前にも確かめる", async () => {
      const Location = () => <p>{`場所: ${useLocation().search}`}</p>;
      const action = vi.fn();
      // 同じ URL のリンクかどうかは、ブラウザの今の URL と比べる
      window.history.replaceState(null, "", "/items?item=1");
      render(
        <MemoryRouter initialEntries={["/items?item=1"]}>
          <UiProvider>
            <PanelLink param="item" id={1}>
              項目1
            </PanelLink>
            <PanelLink param="item" id={2}>
              項目2
            </PanelLink>
            <Location />
            <SidePanel title="項目" onClose={vi.fn()}>
              <DirtyForm />
            </SidePanel>
          </UiProvider>
        </MemoryRouter>,
      );
      // 開いている項目のリンクでは移らないので確かめない
      fireEvent.click(screen.getByRole("link", { name: "項目1" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("link", { name: "項目2" }));
      await answerConfirm(/保存していない入力/, "cancel");
      expect(screen.getByText("場所: ?item=1")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("link", { name: "項目2" }));
      await answerConfirm(/保存していない入力/, "confirm");
      expect(await screen.findByText("場所: ?item=2")).toBeInTheDocument();

      void leavePanel(action);
      await answerConfirm(/保存していない入力/, "confirm");
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      window.history.replaceState(null, "", "/");
    });

    it("保存していない入力が無ければ、leavePanel は action をすぐ実行する", () => {
      const action = vi.fn();
      void leavePanel(action);
      expect(action).toHaveBeenCalledTimes(1);
    });

    it("端の項目と一覧にない項目では、移れない理由を分けて示す", async () => {
      const reasonOf = async (siblings: PanelSiblings, name: "前の項目" | "次の項目") => {
        const { unmount } = render(<Harness siblings={siblings} />);
        const button = screen.getByRole("button", { name });
        expect(button).toHaveAttribute("aria-disabled", "true");
        fireEvent.focus(button);
        const reason = (await screen.findByRole("tooltip")).textContent;
        unmount();
        return reason;
      };
      expect(await reasonOf({ previous: null, next: vi.fn() }, "前の項目")).toBe(
        "このページの最初の項目です",
      );
      expect(await reasonOf({ previous: vi.fn(), next: null }, "次の項目")).toBe(
        "このページの最後の項目です",
      );
      const outside = { previous: null, next: null, outsideList: true };
      expect(await reasonOf(outside, "前の項目")).toBe("表示中の一覧にない項目です");
      expect(await reasonOf(outside, "次の項目")).toBe("表示中の一覧にない項目です");
    });

    it("前後へ移った後は、パネルの中の入力欄へフォーカスを移さない", () => {
      render(<Harness siblings={{ previous: null, next: vi.fn() }} />);
      expect(screen.getByText("初めて開いた")).toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
      expect(screen.getByText("移った後")).toBeInTheDocument();
    });
  });
});

describe("PanelFooter", () => {
  it("パネルの中では本文の外の下端に描き、パネルの外ではその場に描く", () => {
    render(
      <MemoryRouter>
        <UiProvider>
          <SidePanel title="項目" onClose={vi.fn()}>
            <form aria-label="パネルのフォーム">
              <PanelFooter status={<span>パネルの状態</span>}>
                <button type="submit">パネルで保存</button>
              </PanelFooter>
            </form>
          </SidePanel>
          <form aria-label="画面のフォーム">
            <PanelFooter>
              <button type="submit">画面で保存</button>
            </PanelFooter>
          </form>
        </UiProvider>
      </MemoryRouter>,
    );
    const panelForm = screen.getByRole("form", { name: "パネルのフォーム" });
    const panelSave = screen.getByRole("button", { name: "パネルで保存" });
    expect(panelForm).not.toContainElement(panelSave);
    expect(screen.getByRole("complementary", { name: "項目" })).toContainElement(panelSave);
    expect(panelSave.parentElement).toContainElement(screen.getByText("パネルの状態"));
    expect(screen.getAllByRole("button", { name: "キャンセル" })).toHaveLength(1);
    expect(screen.getByRole("form", { name: "画面のフォーム" })).toContainElement(
      screen.getByRole("button", { name: "画面で保存" }),
    );
  });
});

describe("panelSiblings", () => {
  const items = [{ id: 1 }, { id: 2 }, { id: 3 }];

  it("表示中の一覧の前後の項目を開く", () => {
    const open = vi.fn();
    const siblings = panelSiblings(items, 2, open);
    siblings.previous?.();
    siblings.next?.();
    expect(open.mock.calls).toEqual([[1], [3]]);
  });

  it("ページの端では、その向きへは移れない", () => {
    expect(panelSiblings(items, 1, vi.fn()).previous).toBeNull();
    expect(panelSiblings(items, 3, vi.fn()).next).toBeNull();
  });

  it("開いている項目が一覧に無い（検索の条件から外れた）ときと、一覧の取得前は、どちらへも移れず、一覧にないことを示す", () => {
    expect(panelSiblings(items, 9, vi.fn())).toEqual({
      previous: null,
      next: null,
      outsideList: true,
    });
    expect(panelSiblings(undefined, 1, vi.fn())).toMatchObject({ outsideList: true });
    expect(panelSiblings(items, 1, vi.fn()).outsideList).toBe(false);
  });
});
