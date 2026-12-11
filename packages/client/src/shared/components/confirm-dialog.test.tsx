import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { type ConfirmOptions, useConfirm } from "./confirm-dialog";
import { UiProvider } from "./ui-provider";

const Harness: React.FC<{ options: ConfirmOptions }> = ({ options }) => {
  const confirm = useConfirm();
  const [result, setResult] = useState("未回答");
  return (
    <>
      <button type="button" onClick={async () => setResult(String(await confirm(options)))}>
        開く
      </button>
      <output>{result}</output>
    </>
  );
};

const open = (options: ConfirmOptions) => {
  render(
    <UiProvider>
      <Harness options={options} />
    </UiProvider>,
  );
  const opener = screen.getByRole("button", { name: "開く" });
  opener.focus();
  fireEvent.click(opener);
  return screen.getByRole("dialog", { name: options.title });
};

describe("useConfirm", () => {
  it("確定すると true で解決し、ダイアログを閉じる", async () => {
    const dialog = open({
      title: "ドメイン「A」を削除してもよろしいですか？",
      confirmLabel: "削除",
    });

    expect(screen.getByRole("button", { name: "キャンセル" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("true"));
    expect(dialog).not.toHaveAttribute("open");
  });

  it("returnFocusTo の要素が DOM から外れていれば、開く前の要素へフォーカスを戻す", async () => {
    open({
      title: "破棄してもよろしいですか？",
      confirmLabel: "破棄",
      returnFocusTo: () => document.createElement("button"),
    });
    fireEvent.click(screen.getByRole("button", { name: "破棄" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "開く" })).toHaveFocus());
  });

  it("Esc はキャンセル扱いで false を返す", async () => {
    const dialog = open({ title: "復元しますか？", confirmLabel: "復元" });

    fireEvent(dialog, new Event("cancel", { cancelable: true }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("false"));
  });

  it("ブラウザの戻る操作で画面が変わったら、確定させずに閉じる", async () => {
    open({ title: "ドメイン「A」を削除してもよろしいですか？", confirmLabel: "削除" });

    fireEvent(window, new PopStateEvent("popstate"));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("false"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("対象名の入力が一致するまで確定できない", async () => {
    open({
      title: "ユーザー「alice」を削除してもよろしいですか？",
      confirmLabel: "削除",
      danger: true,
      typeToConfirm: "alice",
    });
    const confirmButton = screen.getByRole("button", { name: "削除" });
    const input = screen.getByRole("textbox", { name: "確認のため「alice」と入力" });

    fireEvent.change(input, { target: { value: "alic" } });
    expect(confirmButton).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(confirmButton);
    expect(screen.getByRole("status")).toHaveTextContent("未回答");
    // モーダルの外へ出すと最上位レイヤーの下に隠れるので、理由はダイアログの中に出す
    fireEvent.focus(confirmButton);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("「alice」と入力すると確定できます");
    expect(screen.getByRole("dialog")).toContainElement(tooltip);

    fireEvent.change(input, { target: { value: " alice " } });
    expect(confirmButton).not.toHaveAttribute("aria-disabled");
    fireEvent.click(confirmButton);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("true"));
  });
});
