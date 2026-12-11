import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReportHtml, ReportRoot } from "./report-ui";

// 全言語の highlight.js のチャンクを取得できない（デプロイ後の古いチャンクなど）
vi.mock("highlight.js", () => {
  throw new Error("chunk not found");
});

describe("ReportRoot の言語の読み込みの失敗", () => {
  it("PDF の描画が失敗として扱う data-report-error を出し、data-report-ready を付けない", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { container } = render(
        <ReportRoot>
          <ReportHtml markdown={"```nginx\nserver { listen 80; }\n```"} />
        </ReportRoot>,
      );

      expect(await screen.findByRole("alert")).toHaveAttribute("data-report-error");
      expect(container.querySelector(".report-preview-root")).not.toHaveAttribute(
        "data-report-ready",
      );
      expect(consoleError).toHaveBeenCalledWith(
        "コードブロックの言語の読み込みに失敗しました",
        expect.any(Error),
      );
    } finally {
      consoleError.mockRestore();
    }
  });
});
