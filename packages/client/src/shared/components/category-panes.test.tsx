import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { CategoryPanes, PaneItem } from "./category-panes";

const GROUPS = {
  matched: [
    { category: "認証", items: ["a1", "a2", "a3", "a4"] },
    { category: "認可", items: ["b1", "b2"] },
  ],
  unmatched: [],
};

/** テンプレートから挿入と同じく、フォーカスした行を選ぶ listbox */
const Listbox = () => {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <CategoryPanes
      itemName="テンプレート"
      groups={GROUPS}
      activeKey={activeKey}
      onActiveKeyChange={setActiveKey}
      renderCount={(group) => `${group.items.length}件`}
      listbox
      selectedItemId={selectedId ?? undefined}
      renderItems={(group) =>
        group.items.map((id) => (
          <PaneItem key={id} tabStopId={id}>
            {/* biome-ignore lint/a11y/useFocusableInteractive: tabIndex は PaneItem が付ける */}
            <li
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: 一覧が listbox になる
              role="option"
              aria-selected={id === selectedId}
              onFocus={() => setSelectedId(id)}
            >
              {id}
            </li>
          </PaneItem>
        ))
      }
    />
  );
};

describe("CategoryPanes", () => {
  it("分類を切り替えて戻っても、右の一覧へ移ったフォーカスは選んだ行に入り、選択を変えない", () => {
    render(<Listbox />);
    screen.getByRole("option", { name: "a3" }).focus();
    fireEvent.click(screen.getByRole("button", { name: /認可/ }));
    const back = screen.getByRole("button", { name: /認証/ });
    fireEvent.click(back);

    back.focus();
    fireEvent.keyDown(back, { key: "ArrowRight" });

    const selected = screen.getByRole("option", { name: "a3" });
    expect(selected).toHaveFocus();
    expect(selected).toHaveAttribute("aria-selected", "true");
  });
});
