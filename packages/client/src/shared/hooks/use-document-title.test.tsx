import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useDocumentTitle } from "./use-document-title";

const Page: React.FC<{ title?: string }> = ({ title }) => {
  useDocumentTitle(title);
  return null;
};

describe("useDocumentTitle", () => {
  it("画面の題名の後ろにアプリ名を付け、題名が変わると付け直す", () => {
    const { rerender } = render(<Page title="ドメイン" />);
    expect(document.title).toBe("ドメイン - Riskarm");

    rerender(<Page title="Finding" />);
    expect(document.title).toBe("Finding - Riskarm");
  });

  it("題名が無ければアプリ名だけにする", () => {
    render(<Page />);
    expect(document.title).toBe("Riskarm");
  });

  it("画面を離れたらアプリ名だけに戻す", () => {
    const { unmount } = render(<Page title="ドメイン" />);
    unmount();
    expect(document.title).toBe("Riskarm");
  });
});
