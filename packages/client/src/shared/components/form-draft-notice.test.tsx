// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { DraftRestoreBanner, DraftSavedStatus } from "./form-draft-notice";

const DraftForm: React.FC = () => {
  const [shown, setShown] = useState(true);
  const pending = shown ? { savedAt: new Date(), serverUpdated: false } : null;
  return (
    <form>
      <DraftRestoreBanner
        pending={pending}
        parentGap={4}
        onRestore={() => setShown(false)}
        onDiscard={() => setShown(false)}
      />
      <input type="file" aria-label="画像" className="hidden" />
      <input type="text" aria-label="タイトル" />
    </form>
  );
};

describe("DraftRestoreBanner", () => {
  it("復元・破棄でバナーが消えても、フォーカスはフォームの最初の欄へ移す", () => {
    for (const name of ["復元", "破棄"]) {
      render(<DraftForm />);
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("textbox", { name: "タイトル" })).toHaveFocus();
      cleanup();
    }
  });
});

describe("DraftRestoreBanner のフォーカスできる欄が無いフォーム", () => {
  it("知らせの外のフォームのボタンへフォーカスを移す", () => {
    const Form: React.FC = () => {
      const [shown, setShown] = useState(true);
      return (
        <form>
          <DraftRestoreBanner
            pending={shown ? { savedAt: new Date(), serverUpdated: false } : null}
            parentGap={4}
            onRestore={() => setShown(false)}
            onDiscard={() => setShown(false)}
          />
          <button type="button">表示を切り替える</button>
        </form>
      );
    };
    render(<Form />);
    fireEvent.click(screen.getByRole("button", { name: "復元" }));
    expect(screen.getByRole("button", { name: "表示を切り替える" })).toHaveFocus();
  });
});

describe("DraftSavedStatus", () => {
  it("保存する前から role=status を置き、最初の保存の時刻も同じ領域に出す", () => {
    const { rerender } = render(<DraftSavedStatus savedAt={null} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    rerender(<DraftSavedStatus savedAt={new Date()} />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("下書き保存済み");
  });
});
