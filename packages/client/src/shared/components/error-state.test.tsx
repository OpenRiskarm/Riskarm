import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { ApiError } from "../api/client";
import { ErrorState } from "./error-state";

describe("ErrorState", () => {
  it("取得の失敗は原因を alert で示し、再試行できる", () => {
    const onRetry = vi.fn();
    renderWithProviders(
      <ErrorState
        title="データの取得に失敗しました"
        error={new ApiError(500, null, "Internal Server Error")}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "データの取得に失敗しました: サーバーでエラーが発生しました。時間をおいて再試行してください",
    );
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("404 やデータ無しは「見つかりません」として戻り先を示す", () => {
    renderWithProviders(
      <ErrorState
        error={new ApiError(404, null, "Not Found")}
        notFoundMessage="ドメインが見つかりません。"
        back={{ to: "/domains", label: "ドメインに戻る" }}
      />,
    );

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("ドメインが見つかりません。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ドメインに戻る" })).toHaveAttribute(
      "href",
      "/domains",
    );
  });

  it("見つからないときだけ notFoundBack に戻し、ほかの失敗では back に戻す", () => {
    const props = {
      notFoundMessage: "ドメインが見つかりません。",
      back: { to: "/domains/1", label: "ドメインの詳細に戻る" },
      notFoundBack: { to: "/domains", label: "ドメインに戻る" },
    };
    const { unmount } = renderWithProviders(
      <ErrorState error={new ApiError(404, null, "Not Found")} {...props} />,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/domains");
    unmount();

    renderWithProviders(
      <ErrorState error={new ApiError(500, null, "Internal Server Error")} {...props} />,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/domains/1");
  });

  it("画面全体を置き換える表示は、見つからないときも失敗のときも題名を h1 にする", () => {
    const { unmount } = renderWithProviders(
      <ErrorState error={null} notFoundMessage="ページが見つかりません。" />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ページが見つかりません。");
    unmount();

    const { unmount: unmountFailure } = renderWithProviders(
      <ErrorState
        error={new Error("通信に失敗しました")}
        title="画面を読み込めませんでした"
        fullPage
      />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "画面を読み込めませんでした",
    );
    unmountFailure();

    // 見つからないときの表示を指定した画面でも、404 以外の失敗は題名の無いエラーとして示す
    renderWithProviders(
      <ErrorState
        error={new ApiError(500, null, "Internal Server Error")}
        notFoundMessage="ドメインが見つかりません。"
      />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("エラー");
  });

  it("画面の一部の表示では見出しを置かない", () => {
    renderWithProviders(
      <ErrorState error={null} notFoundMessage="診断項目が見つかりません。" fullPage={false} />,
    );
    expect(screen.queryByRole("heading")).toBeNull();
  });
});
