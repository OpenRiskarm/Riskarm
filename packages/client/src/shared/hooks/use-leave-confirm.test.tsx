// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { useLeaveConfirm } from "./use-leave-confirm";

const Page: React.FC = () => {
  useLeaveConfirm(true, "破棄して移動しますか？");
  return (
    <>
      <a href="/other">移動</a>
      <a href="/here#section">見出しへ</a>
      <a href="/file.csv" download>
        保存
      </a>
      <a href="blob:http://localhost/abc">blob</a>
      <a href="/other" aria-disabled="true">
        押せない
      </a>
    </>
  );
};

describe("useLeaveConfirm", () => {
  it("画面を離れるリンクだけ確認し、ハッシュだけ違う・download・http(s) 以外・押せないリンクは捕まえない", async () => {
    renderWithProviders(<Page />, { route: "/here" });
    // jsdom はリンクで移動できないので、捕まえなかったクリックは後から既定の動作を止める
    document.addEventListener("click", (event) => event.preventDefault());
    for (const name of ["見出しへ", "保存", "blob", "押せない"]) {
      fireEvent.click(screen.getByRole("link", { name }));
    }
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "移動" }));
    expect(
      await screen.findByRole("dialog", { name: "破棄して移動しますか？" }),
    ).toBeInTheDocument();
  });
});
