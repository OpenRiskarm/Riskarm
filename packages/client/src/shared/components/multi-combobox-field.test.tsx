import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MultiComboboxField } from "./multi-combobox-field";

const options = [
  { value: "1", label: "AWS" },
  { value: "2", label: "GCP" },
  { value: "3", label: "GraphQL" },
];

const Harness: React.FC<{ initial: string[]; onChange: (value: string[]) => void }> = ({
  initial,
  onChange,
}) => {
  const [value, setValue] = useState(initial);
  return (
    <MultiComboboxField
      label="属性"
      options={options}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
};

const renderField = (initial: string[]) => {
  const onChange = vi.fn();
  render(<Harness initial={initial} onChange={onChange} />);
  return { onChange };
};

const openSearch = async () => {
  fireEvent.click(screen.getByRole("button", { name: /^属性/ }));
  return screen.findByRole("combobox", { name: "検索" });
};

describe("MultiComboboxField", () => {
  it("検索した候補を Enter で追加し、一覧は開いたままにする", async () => {
    const { onChange } = renderField(["1"]);
    const search = await openSearch();

    fireEvent.change(search, { target: { value: "gc" } });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["GCP"]);
    fireEvent.keyDown(search, { key: "Enter" });

    expect(onChange).toHaveBeenLastCalledWith(["1", "2"]);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "GCP を削除" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("option").map((option) => option.getAttribute("aria-checked")),
    ).toEqual(["true", "true", "false"]);
  });

  it("ブロックの×で、その値だけを削除する", () => {
    const { onChange } = renderField(["1", "2"]);

    const removeButton = screen.getByRole("button", { name: "AWS を削除" });
    removeButton.focus();
    fireEvent.click(removeButton);

    expect(onChange).toHaveBeenLastCalledWith(["2"]);
    expect(screen.queryByRole("button", { name: "AWS を削除" })).toBeNull();
    expect(screen.getByRole("button", { name: "GCP を削除" })).toHaveFocus();
  });

  it("空の入力欄で Backspace を押すと、最後のブロックを削除する", async () => {
    const { onChange } = renderField(["1", "2"]);
    const search = await openSearch();

    fireEvent.change(search, { target: { value: "x" } });
    fireEvent.keyDown(search, { key: "Backspace" });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(search, { target: { value: "" } });
    fireEvent.keyDown(search, { key: "Backspace" });
    expect(onChange).toHaveBeenLastCalledWith(["1"]);
  });
});
