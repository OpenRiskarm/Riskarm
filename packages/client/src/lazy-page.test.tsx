// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyPage } from "./lazy-page";

describe("lazyPage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("読み込んだ画面を描く", async () => {
    const Page = lazyPage(async () => () => <p>画面</p>);
    render(
      <Suspense fallback={null}>
        <Page />
      </Suspense>,
    );
    expect(await screen.findByText("画面")).toBeInTheDocument();
  });

  it("読み込みに失敗したら原因を示し、再読み込みでページを読み込み直す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload });
    const Page = lazyPage(() =>
      Promise.reject(new TypeError("Failed to fetch dynamically imported module")),
    );
    render(
      <Suspense fallback={null}>
        <Page />
      </Suspense>,
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "再読み込み" });
    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
    // 読み込み直すまでの間に、もう一度押しても読み込みを重ねない
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("画面の読み込みの失敗は文書の題名と h1 に示し、タブの中身の失敗では親の画面の題名と h1 を変えない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fail = () => Promise.reject(new TypeError("Failed to fetch"));
    const Page = lazyPage(fail);
    const { unmount } = render(
      <Suspense fallback={null}>
        <Page />
      </Suspense>,
    );
    await screen.findByRole("alert");
    expect(document.title).toBe("画面を読み込めませんでした - Riskarm");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "画面を読み込めませんでした",
    );
    unmount();

    document.title = "ドメイン - Riskarm";
    const Tab = lazyPage(fail, { tab: true });
    render(
      <Suspense fallback={null}>
        <Tab />
      </Suspense>,
    );
    await screen.findByRole("alert");
    expect(document.title).toBe("ドメイン - Riskarm");
    expect(screen.queryByRole("heading")).toBeNull();
  });
});
