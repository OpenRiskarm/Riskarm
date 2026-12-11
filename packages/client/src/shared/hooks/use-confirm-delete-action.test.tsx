// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { answerConfirm, renderWithUi } from "../../test/test-utils";
import {
  type ConfirmDeleteActionOptions,
  useConfirmDeleteAction,
} from "./use-confirm-delete-action";

const Harness: React.FC<Omit<ConfirmDeleteActionOptions, "title" | "pending">> = (options) => {
  const deleteAction = useConfirmDeleteAction();
  const action = deleteAction({
    title: "対象を削除してもよろしいですか？",
    pending: false,
    ...options,
  });
  return (
    <button type="button" onClick={action.onSelect}>
      {action.label}
    </button>
  );
};

describe("useConfirmDeleteAction", () => {
  it("確定したら onConfirm を呼ぶ", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    renderWithUi(<Harness onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button"));
    await answerConfirm("対象を削除してもよろしいですか？", "confirm");
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("キャンセルしたら onConfirm を呼ばずに onCancel を呼ぶ", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    renderWithUi(<Harness onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button"));
    await answerConfirm("対象を削除してもよろしいですか？", "cancel");
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("名前の入力を求めると、一致するまで確定できない", async () => {
    const onConfirm = vi.fn();
    renderWithUi(<Harness onConfirm={onConfirm} typeToConfirm="alice" />);
    fireEvent.click(screen.getByRole("button"));
    await answerConfirm("対象を削除してもよろしいですか？", "confirm", "alice");
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
  });

  it("元に戻せない削除は、本文の後に元に戻せないことを書く", async () => {
    renderWithUi(<Harness onConfirm={vi.fn()} body="3 件から外れます。" irreversible />);
    fireEvent.click(screen.getByRole("button"));
    expect(
      await screen.findByRole("dialog", { name: "対象を削除してもよろしいですか？" }),
    ).toHaveAccessibleDescription("3 件から外れます。 元に戻せません。");
  });
});
