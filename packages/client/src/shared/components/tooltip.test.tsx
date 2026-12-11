import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tooltip } from "./tooltip";
import { UiProvider } from "./ui-provider";

describe("Tooltip", () => {
  it("内容が無い間にフォーカスを通った起点は、後で内容が付いても勝手に開かない", () => {
    const ui = (content?: string) => (
      <UiProvider>
        <Tooltip content={content}>
          <button type="button">操作</button>
        </Tooltip>
      </UiProvider>
    );
    const { rerender } = render(ui());
    const button = screen.getByRole("button", { name: "操作" });
    fireEvent.focus(button);
    fireEvent.blur(button);

    rerender(ui("理由"));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
