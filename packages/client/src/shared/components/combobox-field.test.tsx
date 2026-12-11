import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ComboboxField } from "./combobox-field";

const options = [
  { value: "1", label: "SQLインジェクション" },
  { value: "2", label: "クロスサイトスクリプティング" },
];

const renderCombobox = (props: Partial<React.ComponentProps<typeof ComboboxField>> = {}) => {
  const onChange = vi.fn();
  render(
    <ComboboxField
      label="診断観点"
      options={options}
      value={null}
      onChange={onChange}
      placeholder="診断観点を選択"
      {...props}
    />,
  );
  return { onChange, trigger: screen.getByRole("button", { name: /診断観点/ }) };
};

describe("ComboboxField", () => {
  it("aria-disabled の間はフォーカスを残したまま一覧を開かない", () => {
    const { trigger } = renderCombobox({ "aria-disabled": true });
    act(() => trigger.focus());

    fireEvent.click(trigger);

    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("開いたまま aria-disabled になったら閉じ、戻っても開き直さない", async () => {
    const onBlur = vi.fn();
    const props = { label: "診断観点", options, value: null, onChange: vi.fn(), onBlur };
    const { rerender } = render(<ComboboxField {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /診断観点/ }));
    await screen.findByRole("listbox");

    rerender(<ComboboxField {...props} aria-disabled />);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onBlur).toHaveBeenCalled();

    rerender(<ComboboxField {...props} />);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("検索して選んだ値を返す", async () => {
    const { onChange, trigger } = renderCombobox();

    fireEvent.click(trigger);
    fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
      target: { value: "クロス" },
    });

    expect(screen.queryByRole("option", { name: "SQLインジェクション" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "クロスサイトスクリプティング" }));
    expect(onChange).toHaveBeenCalledWith("2");
  });

  it("ダイアログの中では一覧をダイアログ内に出し、操作できるようにする", async () => {
    render(
      <dialog open aria-label="展開">
        <ComboboxField label="診断観点" options={options} value={null} onChange={vi.fn()} />
      </dialog>,
    );

    fireEvent.click(screen.getByRole("button", { name: /診断観点/ }));
    expect(screen.getByRole("dialog", { name: "展開" })).toContainElement(
      await screen.findByRole("listbox"),
    );
  });

  it("表示名だけで検索し、内部の値には一致させない", async () => {
    const { trigger } = renderCombobox();

    fireEvent.click(trigger);
    fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
      target: { value: "2" },
    });

    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("空文字の値を含む選択肢もキーボードで選べる", async () => {
    const { onChange, trigger } = renderCombobox({
      options: [{ value: "", label: "なし" }, ...options],
    });

    fireEvent.click(trigger);
    const search = await screen.findByRole("combobox", { name: "検索" });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("1");
  });

  it("選択中の項目をボタンの名前に含め、一覧では選択中の項目にチェックを付ける", async () => {
    const { trigger } = renderCombobox({ value: "1" });
    expect(trigger).toHaveAccessibleName("診断観点 SQLインジェクション");

    fireEvent.click(trigger);
    expect(await screen.findByRole("option", { name: "SQLインジェクション" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("option", { name: "クロスサイトスクリプティング" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("一覧を開かずにフォーカスが外れたときも onBlur を呼ぶ", () => {
    const onBlur = vi.fn();
    const { trigger } = renderCombobox({ onBlur });
    trigger.focus();
    fireEvent.blur(trigger);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("onCreate があれば、入力した名前で新規作成できる", async () => {
    const onCreate = vi.fn();
    const { trigger } = renderCombobox({ onCreate });

    fireEvent.click(trigger);
    fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
      target: { value: "  CSRF " },
    });
    fireEvent.click(screen.getByRole("option", { name: "「CSRF」を新規作成" }));

    expect(onCreate).toHaveBeenCalledWith("CSRF");
  });

  it("一致する候補が無いときは新規作成を先頭に、部分一致の候補があるときは末尾に出す", async () => {
    const { trigger } = renderCombobox({ onCreate: vi.fn() });

    fireEvent.click(trigger);
    const search = await screen.findByRole("combobox", { name: "検索" });
    fireEvent.change(search, { target: { value: "CSRF" } });
    expect(screen.getAllByRole("option")[0]).toHaveAccessibleName("「CSRF」を新規作成");

    fireEvent.change(search, { target: { value: "クロス" } });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "クロスサイトスクリプティング",
      "「クロス」を新規作成",
    ]);

    fireEvent.change(search, { target: { value: "sqlインジェクション" } });
    expect(screen.queryByRole("option", { name: /新規作成/ })).toBeNull();
  });

  it("検索欄は、候補の表示名と一致する入力を Enter でも欄の外を押しても候補の値で確定する", async () => {
    for (const commit of ["Enter", "outside"] as const) {
      const onCreate = vi.fn();
      const { onChange, trigger } = renderCombobox({ search: true, onCreate });

      fireEvent.click(trigger);
      const search = await screen.findByRole("combobox", { name: "検索" });
      fireEvent.change(search, { target: { value: " sqlインジェクション " } });
      if (commit === "Enter") fireEvent.keyDown(search, { key: "Enter" });
      else {
        // Radix は開いた後の次のタスクから欄の外の操作を待ち、押してから離した（click）ときに閉じる
        await new Promise((resolve) => setTimeout(resolve, 0));
        fireEvent.pointerDown(document.body);
        fireEvent.click(document.body);
      }

      expect(onChange).toHaveBeenCalledWith("1");
      expect(onCreate).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("検索欄は、部分一致や大文字小文字だけが違う候補が先に並んでも、入力と同じ表示名の候補で確定する", async () => {
    const users = [
      { value: "1", label: "admin-bob" },
      { value: "2", label: "Bob" },
      { value: "3", label: "bob" },
    ];
    for (const commit of ["Enter", "outside"] as const) {
      const { onChange, trigger } = renderCombobox({
        search: true,
        onCreate: vi.fn(),
        options: users,
      });

      fireEvent.click(trigger);
      const search = await screen.findByRole("combobox", { name: "検索" });
      fireEvent.change(search, { target: { value: "bob" } });
      if (commit === "Enter") fireEvent.keyDown(search, { key: "Enter" });
      else {
        await new Promise((resolve) => setTimeout(resolve, 0));
        fireEvent.pointerDown(document.body);
        fireEvent.click(document.body);
      }

      expect(onChange).toHaveBeenCalledWith("3");
      cleanup();
    }
  });

  it("freeText の欄は、選択肢に無い現在の値を表示し、入力をそのまま値にする", async () => {
    const { onChange, trigger } = renderCombobox({ freeText: true, value: "CSRF" });
    expect(trigger).toHaveTextContent("CSRF");

    fireEvent.click(trigger);
    expect(screen.getByRole("option", { name: "CSRF" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "検索" }), {
      target: { value: " XXE " },
    });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "検索" }), { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("XXE");
  });

  it("clearable の欄は「なし」で空にできる", async () => {
    const { onChange, trigger } = renderCombobox({ clearable: true, value: "1" });

    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("option", { name: "なし" }));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("エラーをトリガーに紐付ける", () => {
    const { trigger } = renderCombobox({ error: "診断観点を選択してください", required: true });
    expect(trigger).toHaveAttribute("aria-invalid", "true");
    expect(trigger).toHaveAttribute("aria-required", "true");
    expect(trigger).toHaveAccessibleDescription("診断観点を選択してください");
  });
});
