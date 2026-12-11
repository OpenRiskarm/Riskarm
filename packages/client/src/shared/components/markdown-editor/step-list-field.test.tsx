import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { renderWithUi } from "../../../test/test-utils";
import { StepListField } from "./step-list-field";

interface Values {
  reproductionSteps: { value: string }[];
}

function Harness({ initial, onSubmit }: { initial: string[]; onSubmit: (v: Values) => void }) {
  const { control, handleSubmit } = useForm<Values>({
    defaultValues: { reproductionSteps: initial.map((value) => ({ value })) },
  });
  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <StepListField control={control} />
      <button type="submit">保存</button>
    </form>
  );
}

async function submitted(onSubmit: ReturnType<typeof vi.fn>) {
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  const values = onSubmit.mock.lastCall?.[0] as Values;
  return values.reproductionSteps.map((s) => s.value);
}

describe("StepListField", () => {
  it("手順ごとに Markdown エディタを表示する", async () => {
    renderWithUi(<Harness initial={["手順A", "手順B"]} onSubmit={vi.fn()} />);
    expect(await screen.findByRole("textbox", { name: "再現手順 1" })).toHaveTextContent("手順A");
    expect(await screen.findByRole("textbox", { name: "再現手順 2" })).toHaveTextContent("手順B");
  });

  it("エディタで編集した内容を送信する", async () => {
    const onSubmit = vi.fn();
    renderWithUi(<Harness initial={[""]} onSubmit={onSubmit} />);
    const textbox = await screen.findByRole("textbox", { name: "再現手順 1" });
    const view = EditorView.findFromDOM(textbox.closest(".cm-editor") as HTMLElement);
    act(() => view?.dispatch({ changes: { from: 0, insert: "```http\nGET / HTTP/1.1\n```" } }));
    expect(await submitted(onSubmit)).toEqual(["```http\nGET / HTTP/1.1\n```"]);
  });

  it("直後への追加・並べ替え・削除ができる", async () => {
    const onSubmit = vi.fn();
    renderWithUi(<Harness initial={["A", "B"]} onSubmit={onSubmit} />);
    await screen.findByRole("textbox", { name: "再現手順 2" });

    fireEvent.click(screen.getByRole("button", { name: "再現手順 1 の直後に手順を追加" }));
    fireEvent.click(screen.getByRole("button", { name: "再現手順 3 を上へ移動" }));
    expect(await submitted(onSubmit)).toEqual(["A", "B", ""]);

    fireEvent.click(screen.getByRole("button", { name: "再現手順 1 を下へ移動" }));
    fireEvent.click(screen.getByRole("button", { name: "再現手順 3 を削除" }));
    expect(await submitted(onSubmit)).toEqual(["B", "A"]);
  });

  it("端の手順は範囲外へ移動できず、最後の1件は削除できない", async () => {
    renderWithUi(<Harness initial={["A"]} onSubmit={vi.fn()} />);
    await screen.findByRole("textbox", { name: "再現手順 1" });
    expect(screen.getByRole("button", { name: "再現手順 1 を上へ移動" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "再現手順 1 を下へ移動" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "再現手順 1 を削除" })).toBeDisabled();
  });

  describe("キーボード操作でフォーカスを失わない", () => {
    it("下へ移動したら、移動先の同じボタンにフォーカスを残す", async () => {
      renderWithUi(<Harness initial={["A", "B", "C"]} onSubmit={vi.fn()} />);
      await screen.findByRole("textbox", { name: "再現手順 3" });
      const button = screen.getByRole("button", { name: "再現手順 1 を下へ移動" });
      button.focus();
      fireEvent.click(button);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "再現手順 2 を下へ移動" })).toHaveFocus(),
      );
    });

    it("先頭まで上げてボタンが押せなくなったら、下へ移動ボタンにフォーカスする", async () => {
      renderWithUi(<Harness initial={["A", "B"]} onSubmit={vi.fn()} />);
      await screen.findByRole("textbox", { name: "再現手順 2" });
      const button = screen.getByRole("button", { name: "再現手順 2 を上へ移動" });
      button.focus();
      fireEvent.click(button);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "再現手順 1 を下へ移動" })).toHaveFocus(),
      );
    });

    it("削除したら、同じ位置に来た手順の削除ボタンにフォーカスする", async () => {
      renderWithUi(<Harness initial={["A", "B", "C"]} onSubmit={vi.fn()} />);
      await screen.findByRole("textbox", { name: "再現手順 3" });
      const button = screen.getByRole("button", { name: "再現手順 3 を削除" });
      button.focus();
      fireEvent.click(button);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "再現手順 2 を削除" })).toHaveFocus(),
      );
    });
  });

  it("手順のプレビューは保存後の表示と同じく、先頭の手書き番号を入れ子リストにしない", async () => {
    renderWithUi(<Harness initial={["1. ' OR 1=1 -- を送信"]} onSubmit={vi.fn()} />);
    await screen.findByRole("textbox", { name: "再現手順 1" });
    fireEvent.click(screen.getByRole("radio", { name: "プレビュー" }));
    const preview = screen.getByRole("region", { name: "プレビュー表示" });
    expect(preview.querySelector("ol")).toBeNull();
    expect(preview).toHaveTextContent("1. ' OR 1=1 -- を送信");
  });

  it("配列の名前・手順の名前・追加する値を指定でき、手順ごとに追加の欄を置ける", async () => {
    interface FlowValues {
      steps: { value: string; note: string }[];
    }
    const onSubmit = vi.fn();
    function FlowHarness() {
      const { control, handleSubmit, register } = useForm<FlowValues>({
        defaultValues: { steps: [{ value: "A", note: "x" }] },
      });
      return (
        <form onSubmit={handleSubmit(onSubmit)}>
          <StepListField
            control={control}
            name="steps"
            stepLabel="ステップ"
            shortLabel="ステップ"
            addLabel="ステップを追加"
            emptyStep={{ value: "", note: "" }}
            renderStepFields={(index) => (
              <input aria-label={`メモ ${index + 1}`} {...register(`steps.${index}.note`)} />
            )}
          />
          <button type="submit">保存</button>
        </form>
      );
    }
    renderWithUi(<FlowHarness />);
    expect(await screen.findByRole("textbox", { name: "ステップ 1" })).toHaveTextContent("A");
    fireEvent.click(screen.getByRole("button", { name: "ステップを追加" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "メモ 2" }), {
      target: { value: "y" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ステップ 2 を上へ移動" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.lastCall?.[0]).toMatchObject({
      steps: [
        { value: "", note: "y" },
        { value: "A", note: "x" },
      ],
    });
  });

  it("末尾に手順を追加できる", async () => {
    const onSubmit = vi.fn();
    renderWithUi(<Harness initial={["A"]} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: "再現手順を追加" }));
    expect(await screen.findByRole("textbox", { name: "再現手順 2" })).toBeInTheDocument();
    expect(await submitted(onSubmit)).toEqual(["A", ""]);
  });
});
