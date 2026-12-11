import { undoDepth } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadAttachmentApi } from "../../api/attachments";
import { toast } from "../toast";
import { MarkdownEditor } from "./markdown-editor";

vi.mock("../toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../api/attachments", () => ({ uploadAttachmentApi: vi.fn() }));

function getView(container: HTMLElement): EditorView {
  const dom = container.querySelector(".cm-editor");
  const view = dom && EditorView.findFromDOM(dom as HTMLElement);
  if (!view) throw new Error("CodeMirror が描画されていない");
  return view;
}

function Harness({ initial = "", onChange }: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <span id="label">説明</span>
      <MarkdownEditor
        labelId="label"
        value={value}
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
      />
    </>
  );
}

describe("MarkdownEditor", () => {
  it("ラベルで名前付けされた textbox として初期値を表示する", () => {
    const { container } = render(<Harness initial="# 見出し" />);
    expect(screen.getByRole("textbox", { name: "説明" })).toHaveTextContent("# 見出し");
    // 元に戻す（Ctrl+Z）で初期値が消えない
    expect(undoDepth(getView(container).state)).toBe(0);
  });

  it("入力を onChange で通知する", () => {
    const onChange = vi.fn();
    const { container } = render(<Harness onChange={onChange} />);
    act(() => getView(container).dispatch({ changes: { from: 0, insert: "abc" } }));
    expect(onChange).toHaveBeenLastCalledWith("abc");
  });

  it("ツールバーの太字で選択範囲を囲む", () => {
    const onChange = vi.fn();
    const { container } = render(<Harness initial="強調" onChange={onChange} />);
    const view = getView(container);
    act(() => view.dispatch({ selection: { anchor: 0, head: 2 } }));
    fireEvent.click(screen.getByRole("button", { name: /太字/ }));
    expect(onChange).toHaveBeenLastCalledWith("**強調**");
  });

  it("Ctrl+B で太字にする（CodeMirror 既定の Mod-i 等より優先）", () => {
    const onChange = vi.fn();
    const { container } = render(<Harness initial="強調" onChange={onChange} />);
    const view = getView(container);
    act(() => view.dispatch({ selection: { anchor: 0, head: 2 } }));
    fireEvent.keyDown(view.contentDOM, { key: "b", ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith("**強調**");
    fireEvent.keyDown(view.contentDOM, { key: "i", ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith("***強調***");
  });

  it("外部から value が変わればエディタにも反映する（テンプレート適用・下書き復元）", () => {
    const { container, rerender } = render(
      <MarkdownEditor labelId="x" value="old" onChange={() => {}} />,
    );
    rerender(<MarkdownEditor labelId="x" value="new" onChange={() => {}} />);
    expect(getView(container).state.doc.toString()).toBe("new");
  });

  it("入力直後に古い value で描画されても、後から最新の value に揃えたまま戻さない", async () => {
    // 画像2枚のアップロード完了が続くと、1枚目の時点の value で描画されることがある
    const { container, rerender } = render(
      <MarkdownEditor labelId="x" value="" onChange={() => {}} />,
    );
    const view = getView(container);
    act(() => view.dispatch({ changes: { from: 0, insert: "a" } }));
    act(() => view.dispatch({ changes: { from: 1, insert: "b" } }));
    rerender(<MarkdownEditor labelId="x" value="a" onChange={() => {}} />);
    rerender(<MarkdownEditor labelId="x" value="ab" onChange={() => {}} />);
    // @uiw/react-codemirror は入力から 1ms 間隔の 200 回の tick が終わるまで value の反映を保留する
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(view.state.doc.toString()).toBe("ab");
  });

  it("エディタが作られる前に value が変わっても反映する", () => {
    function ChangesOnMount() {
      const [value, setValue] = useState("old");
      // 描画直後（CodeMirror のビューができる前）に変える
      useLayoutEffect(() => setValue("new"), []);
      return <MarkdownEditor labelId="x" value={value} onChange={setValue} />;
    }
    const { container } = render(<ChangesOnMount />);
    expect(getView(container).state.doc.toString()).toBe("new");
  });

  it("プレビューに切り替えると報告書と同じレンダリングで表示する", () => {
    render(<Harness initial="**重要**" />);
    fireEvent.click(screen.getByRole("radio", { name: "プレビュー" }));
    expect(
      within(screen.getByRole("region", { name: "プレビュー表示" })).getByText("重要").tagName,
    ).toBe("STRONG");
    expect(screen.getByRole("radio", { name: "プレビュー" })).toBeChecked();
  });

  it("初期表示は分割で、エディタとプレビューを両方表示する", () => {
    render(<Harness initial="**重要**" />);
    expect(screen.getByRole("radio", { name: "分割" })).toBeChecked();
    expect(screen.getByRole("textbox", { name: "説明" })).toBeVisible();
    expect(
      within(screen.getByRole("region", { name: "プレビュー表示" })).getByText("重要").tagName,
    ).toBe("STRONG");
  });

  describe("画像の追加", () => {
    const png = (name: string) => new File([new Uint8Array(4)], name, { type: "image/png" });

    beforeEach(() => {
      vi.mocked(uploadAttachmentApi).mockReset();
      vi.mocked(uploadAttachmentApi).mockImplementation(async (file) => ({
        key: file.name,
        url: `/api/attachments/${file.name}`,
      }));
    });

    it("単一画像の貼り付けは切り抜きダイアログを経由し、カーソル位置に挿入する", async () => {
      const onChange = vi.fn();
      const { container } = render(<Harness initial="前後" onChange={onChange} />);
      const view = getView(container);
      act(() => view.dispatch({ selection: { anchor: 1 } }));
      fireEvent.paste(view.contentDOM, { clipboardData: { files: [png("shot.png")] } });

      const dialog = await screen.findByRole("dialog", { name: "画像の切り抜き" });
      fireEvent.change(within(dialog).getByLabelText("キャプション"), {
        target: { value: "ログイン画面" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "そのまま挿入" }));

      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith(
          "前\n![ログイン画面](/api/attachments/shot.png)\n後",
        ),
      );
      expect(uploadAttachmentApi).toHaveBeenCalledTimes(1);
    });

    it("SVG は切り抜くと PNG に変わるので、貼り付けても切り抜かずにそのまま挿入する", async () => {
      const onChange = vi.fn();
      const { container } = render(<Harness onChange={onChange} />);
      const svg = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });
      fireEvent.paste(getView(container).contentDOM, { clipboardData: { files: [svg] } });

      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith("![](/api/attachments/logo.svg)"),
      );
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("文字も含む貼り付け（Excel の表など）は画像として扱わず、文字として貼り付ける", () => {
      const { container } = render(<Harness />);
      const data: Record<string, string> = {
        "text/plain": "A1\tB1",
        "text/html": "<table><tr><td>A1</td><td>B1</td></tr></table>",
      };
      fireEvent.paste(getView(container).contentDOM, {
        clipboardData: {
          files: [png("cells.png")],
          types: ["text/plain", "text/html", "Files"],
          getData: (type: string) => data[type] ?? "",
        },
      });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(uploadAttachmentApi).not.toHaveBeenCalled();
    });

    it("ブラウザの「画像をコピー」（URL の文字と <img> だけの HTML を伴う）は画像として扱う", async () => {
      const { container } = render(<Harness />);
      const data: Record<string, string> = {
        "text/plain": "https://example.com/shot.png",
        "text/html":
          '<html><body><!--StartFragment--><img src="https://example.com/shot.png"><!--EndFragment--></body></html>',
      };
      fireEvent.paste(getView(container).contentDOM, {
        clipboardData: {
          files: [png("shot.png")],
          types: ["text/html", "text/plain", "Files"],
          getData: (type: string) => data[type] ?? "",
        },
      });
      expect(await screen.findByRole("dialog", { name: "画像の切り抜き" })).toBeInTheDocument();
    });

    it("Finder でコピーした画像ファイル（ファイル名の文字を伴う）は画像として扱う", async () => {
      const { container } = render(<Harness />);
      fireEvent.paste(getView(container).contentDOM, {
        clipboardData: {
          files: [png("shot.png")],
          types: ["text/plain", "Files"],
          getData: (type: string) => (type === "text/plain" ? "shot.png" : ""),
        },
      });
      expect(await screen.findByRole("dialog", { name: "画像の切り抜き" })).toBeInTheDocument();
    });

    it("切り抜きダイアログのキャンセルでは何も挿入せず、エディタにフォーカスを戻す", async () => {
      const onChange = vi.fn();
      const { container } = render(<Harness onChange={onChange} />);
      fireEvent.paste(getView(container).contentDOM, {
        clipboardData: { files: [png("shot.png")] },
      });
      const dialog = await screen.findByRole("dialog", { name: "画像の切り抜き" });
      fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
      expect(uploadAttachmentApi).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
      await waitFor(() => expect(getView(container).contentDOM).toHaveFocus());
    });

    it("ドロップした複数画像は切り抜かずにそのまま挿入する", async () => {
      const onChange = vi.fn();
      const { container } = render(<Harness onChange={onChange} />);
      fireEvent.drop(getView(container).contentDOM, {
        dataTransfer: { files: [png("a.png"), png("b.png")] },
      });
      await waitFor(() =>
        expect(onChange).toHaveBeenLastCalledWith(
          "![](/api/attachments/a.png)\n![](/api/attachments/b.png)",
        ),
      );
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("画像ボタンから選んだファイルを挿入する", async () => {
      const onChange = vi.fn();
      render(<Harness onChange={onChange} />);
      const input = screen.getByLabelText("画像を挿入", { selector: "input" });
      expect(input).toHaveAttribute(
        "accept",
        "image/png,image/jpeg,image/gif,image/webp,image/svg+xml",
      );
      fireEvent.change(input, { target: { files: [png("c.png")] } });
      await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("![](/api/attachments/c.png)"));
    });

    it("アップロード中に onChange が差し替わっても（手順の並べ替えなど）失敗時に後始末できる", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      let fail: (e: Error) => void = () => {};
      vi.mocked(uploadAttachmentApi).mockReturnValue(
        new Promise((_, reject) => {
          fail = reject;
        }),
      );
      const { container, rerender } = render(
        <MarkdownEditor labelId="x" value="" onChange={() => {}} />,
      );
      const view = getView(container);
      fireEvent.drop(view.contentDOM, { dataTransfer: { files: [png("a.png")] } });
      await waitFor(() => expect(view.state.doc.toString()).toContain("アップロード中"));

      // Controller の name が変わると onChange も新しくなり、CodeMirror が再構成される
      rerender(
        <MarkdownEditor labelId="x" value={view.state.doc.toString()} onChange={() => {}} />,
      );
      await act(async () => fail(new Error("boom")));

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("a.png のアップロードに失敗しました: boom"),
      );
      expect(view.state.doc.toString()).toBe("");
    });

    it("アップロード中であることを通知し、失敗理由を toast で表示する", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(uploadAttachmentApi).mockRejectedValue(
        new Error("添付ファイルを保存できませんでした"),
      );
      const onUploadingChange = vi.fn();
      const { container } = render(
        <MarkdownEditor
          labelId="x"
          value=""
          onChange={() => {}}
          onUploadingChange={onUploadingChange}
        />,
      );
      fireEvent.drop(getView(container).contentDOM, { dataTransfer: { files: [png("a.png")] } });
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          "a.png のアップロードに失敗しました: 添付ファイルを保存できませんでした",
        ),
      );
      expect(onUploadingChange).toHaveBeenCalledWith(true);
      await waitFor(() => expect(onUploadingChange).toHaveBeenLastCalledWith(false));
    });
  });

  describe("スニペットメニュー", () => {
    // jsdom は popover の開閉を再現しないので、閉じた状態のまま操作する（開閉は E2E で確認）。
    // 非表示要素は accessible name が空になるため、文言で探す
    const openMenu = () => {
      const menu = screen.getByRole("menu", { hidden: true });
      fireEvent(menu, Object.assign(new Event("toggle"), { newState: "open" }));
      return menu;
    };

    it("HTTP リクエストの雛形を挿入する", () => {
      const onChange = vi.fn();
      render(<Harness onChange={onChange} />);
      fireEvent.click(within(openMenu()).getByText("HTTP リクエスト"));
      expect(onChange.mock.lastCall?.[0]).toMatch(/^```http\nPOST \/path HTTP\/1\.1/);
    });

    it("開くと先頭の項目にフォーカスし、上下キーで移動できる", () => {
      render(<Harness />);
      const menu = openMenu();
      const items = within(menu).getAllByRole("menuitem", { hidden: true });
      expect(items[0]).toHaveFocus();
      fireEvent.keyDown(menu, { key: "ArrowDown" });
      expect(items[1]).toHaveFocus();
      fireEvent.keyDown(menu, { key: "ArrowUp" });
      fireEvent.keyDown(menu, { key: "ArrowUp" });
      expect(items[items.length - 1]).toHaveFocus();
    });

    it("ポインターで開くとメニュー自身にフォーカスし、項目はハイライトしない", () => {
      render(<Harness />);
      fireEvent.pointerDown(document.body);
      const menu = openMenu();
      expect(menu).toHaveFocus();
      const items = within(menu).getAllByRole("menuitem", { hidden: true });
      fireEvent.keyDown(menu, { key: "ArrowUp" });
      expect(items[items.length - 1]).toHaveFocus();
      menu.focus();
      fireEvent.keyDown(menu, { key: " " });
      expect(items[0]).toHaveFocus();
    });

    it("Tab でメニューから出たら閉じる", () => {
      render(<Harness />);
      const menu = openMenu();
      const hide = vi.spyOn(menu, "hidePopover");
      fireEvent.keyDown(menu, { key: "Tab" });
      expect(hide).toHaveBeenCalled();
    });
  });

  it("書式ツールバーは Tab で1回だけ止まり、左右キーでボタン間を移動する", () => {
    render(<Harness />);
    const toolbar = screen.getByRole("toolbar", { name: "書式" });
    const buttons = within(toolbar).getAllByRole("button");
    expect(buttons.filter((b) => b.tabIndex === 0)).toEqual([buttons[0]]);
    buttons[0].focus();
    fireEvent.keyDown(toolbar, { key: "ArrowRight" });
    expect(buttons[1]).toHaveFocus();
    expect(buttons[1].tabIndex).toBe(0);
    expect(buttons[0].tabIndex).toBe(-1);
    fireEvent.keyDown(toolbar, { key: "End" });
    expect(buttons[buttons.length - 1]).toHaveFocus();
    fireEvent.keyDown(toolbar, { key: "ArrowRight" });
    expect(buttons[0]).toHaveFocus();
  });

  it("ショートカットは修飾キーを読みやすく表記する", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "取消線 (Ctrl+Shift+X)" })).toBeInTheDocument();
    // Ctrl+Shift+C は DevTools と衝突するので使わない
    expect(screen.getByRole("button", { name: "コードブロック (Ctrl+Alt+C)" })).toBeInTheDocument();
  });

  it("穴埋めの記号や認証情報があれば件数を表示し、一覧を開ける", async () => {
    render(<Harness initial={"!!TODO!!\nAuthorization: Bearer abcdefghijk"} />);
    fireEvent.click(await screen.findByRole("button", { name: "確認事項 2 件" }));
    expect(document.querySelector(".cm-panel-lint")).not.toBeNull();
  });

  it("プレビュー表示中に確認事項を開くと編集表示に戻して一覧を出す", async () => {
    render(<Harness initial="!!TODO!!" />);
    const button = await screen.findByRole("button", { name: "確認事項 1 件" });
    fireEvent.click(screen.getByRole("radio", { name: "プレビュー" }));
    fireEvent.click(button);
    await waitFor(() => expect(document.querySelector(".cm-panel-lint")).not.toBeNull());
    expect(screen.getByRole("radio", { name: "編集" })).toBeChecked();
  });

  it("確認事項がなければ件数を表示しない", () => {
    render(<Harness initial="問題なし" />);
    expect(screen.queryByRole("button", { name: /確認事項/ })).not.toBeInTheDocument();
  });

  it("アップロード中に外されたら（手順の削除など）アップロード終了を通知する", async () => {
    vi.mocked(uploadAttachmentApi).mockReturnValue(new Promise(() => {}));
    const onUploadingChange = vi.fn();
    const { container, unmount } = render(
      <MarkdownEditor
        labelId="x"
        value=""
        onChange={() => {}}
        onUploadingChange={onUploadingChange}
      />,
    );
    fireEvent.drop(getView(container).contentDOM, {
      dataTransfer: { files: [new File([new Uint8Array(1)], "a.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(onUploadingChange).toHaveBeenCalledWith(true));
    unmount();
    expect(onUploadingChange).toHaveBeenLastCalledWith(false);
  });

  it("文字数を表示する", () => {
    render(<Harness initial="あいう" />);
    expect(screen.getByText("3 文字")).toBeInTheDocument();
  });
});
