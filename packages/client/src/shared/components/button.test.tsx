import { act, fireEvent, render, screen } from "@testing-library/react";
import { Trash2 } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { Button, IconButton } from "./button";
import { UiProvider } from "./ui-provider";

const renderUi = (ui: React.ReactElement) => render(<UiProvider>{ui}</UiProvider>);

describe("Button", () => {
  it("disabledReason があるとフォーカスできたまま押せなくなり、理由をツールチップで示す", async () => {
    const onClick = vi.fn();
    renderUi(
      <Button disabledReason="画像のアップロードが終わると保存できます" onClick={onClick}>
        保存
      </Button>,
    );
    const button = screen.getByRole("button", { name: "保存" });

    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.focus(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "画像のアップロードが終わると保存できます",
    );
  });

  it("disabledReason のボタンはクリックやタップでも理由を示す", async () => {
    renderUi(<Button disabledReason="入力すると確定できます">削除</Button>);
    const button = screen.getByRole("button", { name: "削除" });

    fireEvent.pointerDown(button, { pointerType: "touch" });
    fireEvent.click(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("入力すると確定できます");
  });

  it("data-tooltip-label の文字が見えている間は補足を出さず、隠れているときと押せないときは出す", async () => {
    const { rerender } = renderUi(
      <Button tooltip="選択を解除">
        <span data-tooltip-label>選択を解除</span>
      </Button>,
    );
    const button = screen.getByRole("button", { name: "選択を解除" });
    fireEvent.focus(button);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.blur(button);

    rerender(
      <UiProvider>
        <Button tooltip="選択を解除" aria-label="選択を解除">
          <span data-tooltip-label style={{ display: "none" }}>
            選択を解除
          </span>
        </Button>
      </UiProvider>,
    );
    fireEvent.focus(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("選択を解除");
    fireEvent.blur(button);

    rerender(
      <UiProvider>
        <Button tooltip="選択を解除" disabledReason="変更が終わると操作できます">
          <span data-tooltip-label>選択を解除</span>
        </Button>
      </UiProvider>,
    );
    fireEvent.focus(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("変更が終わると操作できます");
  });

  it("処理中は aria-busy を付け、二重に送信させない", () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    renderUi(
      <form onSubmit={onSubmit}>
        <Button type="submit" pending>
          保存
        </Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "保存" });

    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("IconButton", () => {
  it("ラベルをアクセシブルネームとツールチップに使う", async () => {
    renderUi(<IconButton icon={Trash2} label="Discord #3 チャネルを削除" />);
    const button = screen.getByRole("button", { name: "Discord #3 チャネルを削除" });

    fireEvent.focus(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Discord #3 チャネルを削除");
    // 名前と同じ内容を説明としても読み上げない
    expect(button).not.toHaveAttribute("aria-describedby");
  });
});
