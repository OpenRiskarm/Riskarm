import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Legend } from "./legend";
import { UiProvider } from "./ui-provider";

describe("Legend", () => {
  it("補足のある項目だけをフォーカスでき、補足はツールチップと読み上げ用の文で示す", async () => {
    render(
      <UiProvider>
        <Legend
          groups={[
            {
              caption: "結果",
              entries: [
                { key: "a", mark: null, label: "許可" },
                { key: "b", mark: null, label: "不一致", description: "期待と結果が異なる" },
              ],
            },
          ]}
        />
      </UiProvider>,
    );
    // 補足は読み上げ用の文として置き、画面にはツールチップで出す
    expect(screen.getByText("（期待と結果が異なる）")).toHaveClass("sr-only");
    expect(screen.getByText("許可")).not.toHaveAttribute("tabindex");
    fireEvent.focus(screen.getByText("不一致"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("期待と結果が異なる");
  });

  it("タッチ操作のために、押したときにも補足を出す", async () => {
    render(
      <UiProvider>
        <Legend
          groups={[
            {
              entries: [
                { key: "b", mark: null, label: "不一致", description: "期待と結果が異なる" },
              ],
            },
          ]}
        />
      </UiProvider>,
    );
    fireEvent.click(screen.getByText("不一致"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("期待と結果が異なる");
  });
});
