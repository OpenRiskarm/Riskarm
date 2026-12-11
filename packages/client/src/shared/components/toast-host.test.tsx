// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ModalDialog } from "./modal-dialog";
import { getToastHost } from "./toast-host";

const Dialogs: React.FC<{ outer: boolean; inner: boolean }> = ({ outer, inner }) =>
  outer && (
    <section>
      <ModalDialog aria-label="外側" onDismiss={() => {}}>
        {inner && (
          <ModalDialog aria-label="内側" onDismiss={() => {}}>
            内側
          </ModalDialog>
        )}
      </ModalDialog>
    </section>
  );

describe("通知の出し先", () => {
  it("モーダルの間は一番上のモーダルの中へ移し、閉じたら1つ下のモーダルか body へ戻す", () => {
    const host = getToastHost();
    expect(host.parentElement).toBe(document.body);

    const { rerender } = render(<Dialogs outer inner={false} />);
    const outer = screen.getByRole("dialog", { name: "外側" });
    expect(host.parentElement).toBe(outer);

    rerender(<Dialogs outer inner />);
    expect(host.parentElement).toBe(screen.getByRole("dialog", { name: "内側" }));

    rerender(<Dialogs outer inner={false} />);
    expect(host.parentElement).toBe(outer);

    // モーダルを含む要素ごと外しても、通知は DOM に残る
    rerender(<Dialogs outer={false} inner={false} />);
    expect(host.parentElement).toBe(document.body);
  });
});
