// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithUi } from "../../test/test-utils";
import { HelpTooltip } from "./help-tooltip";

describe("HelpTooltip", () => {
  // ホバーやフォーカスで開いた説明を、続けて押したときに閉じない（押すと開くだけにする）
  it("フォーカスで開いた説明は、押しても閉じず、Esc で閉じる", async () => {
    renderWithUi(<HelpTooltip label="穴埋めの記号">説明の本文</HelpTooltip>);
    const button = screen.getByRole("button", { name: "穴埋めの記号" });

    fireEvent.focus(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("説明の本文");

    fireEvent.click(button);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
