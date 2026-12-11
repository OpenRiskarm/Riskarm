import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithUi } from "../../test/test-utils";
import { CheckboxField, SelectField, TextAreaField, TextField } from "./field";

describe("フォーム部品", () => {
  it("必須の項目はラベルの横に * を付け、aria-required を設定する", () => {
    render(<TextField label="ドメイン名" required />);
    const input = screen.getByRole("textbox", { name: /ドメイン名/ });

    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).not.toHaveAttribute("required");
    expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true");
  });

  it.each([
    ["TextField", <TextField key="t" label="URL" description="例の補足" error="URLを入力" />],
    [
      "TextAreaField",
      <TextAreaField key="a" label="URL" description="例の補足" error="URLを入力" />,
    ],
    [
      "SelectField",
      <SelectField key="s" label="URL" description="例の補足" error="URLを入力">
        <option value="">-</option>
      </SelectField>,
    ],
    [
      "CheckboxField",
      <CheckboxField key="c" label="URL" description="例の補足" error="URLを入力" />,
    ],
  ])("%s はエラーと説明を入力欄に紐付ける", (_name, element) => {
    renderWithUi(element);
    const field = screen.getByLabelText("URL");

    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("例の補足 URLを入力");
  });

  it("説明は常に表示せず、ラベルの横のボタンにフォーカスするとツールチップで出す", async () => {
    renderWithUi(<TextField label="URL" description="例の補足" />);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    act(() => screen.getByRole("button", { name: "URLの説明" }).focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent("例の補足");
  });

  it("説明のボタンを押すと開き、開いた後にもう一度押しても閉じない", async () => {
    renderWithUi(<TextField label="URL" description="例の補足" />);
    const hint = screen.getByRole("button", { name: "URLの説明" });

    // タッチ操作には hover が無いので、押したときに開く
    fireEvent.pointerDown(hint);
    fireEvent.click(hint);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("例の補足");

    // 開いた後に押しても、押している間も含めて説明は消えない
    fireEvent.pointerDown(hint, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip")).toHaveTextContent("例の補足");
    fireEvent.pointerUp(hint, { pointerType: "mouse" });
    fireEvent.click(hint);
    expect(screen.getByRole("tooltip")).toHaveTextContent("例の補足");

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });

  it("エラーが無ければ aria-invalid を付けない", () => {
    render(<TextField label="URL" />);
    expect(screen.getByRole("textbox", { name: "URL" })).not.toHaveAttribute("aria-invalid");
  });
});
