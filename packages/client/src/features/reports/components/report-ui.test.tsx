import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReportHtml, ReportPageLink, ReportRoot, useReportHasPageNumbers } from "./report-ui";

const PageColumnHeading = () => <span>{useReportHasPageNumbers() ? "ページ" : "リンク"}</span>;

describe("ReportRoot", () => {
  it("ページ番号が決まる前は、行き先へのリンクとして「移動」を示す", () => {
    const { container } = render(
      <ReportRoot>
        <ReportPageLink target="finding-1" numberOnly />
        <ReportPageLink target="remediation-1">対策方法</ReportPageLink>
      </ReportRoot>,
    );
    expect(screen.getByRole("link", { name: "指摘事項へ移動" })).toHaveTextContent("移動");
    expect(screen.getByRole("link", { name: "対策方法" })).toHaveAttribute(
      "href",
      "#remediation-1",
    );
    expect(container.querySelectorAll("[data-report-page-pending]")).toHaveLength(2);
  });
  it("確定したページ番号を描画してから印刷処理へ完了を通知する", async () => {
    const { container } = render(
      <ReportRoot>
        <ReportPageLink target="finding-1" numberOnly />
        <ReportPageLink target="remediation-1">対策方法</ReportPageLink>
        <PageColumnHeading />
      </ReportRoot>,
    );
    expect(screen.getByText("リンク")).toBeInTheDocument();
    await act(async () =>
      window.dispatchEvent(
        new CustomEvent("riskarm:report-pagination", {
          detail: { "finding-1": 5, "remediation-1": 7 },
        }),
      ),
    );
    expect(container.querySelector('[data-report-page-target="finding-1"]')).toHaveTextContent(
      "05",
    );
    expect(screen.getByRole("link", { name: "対策方法07ページ" })).toHaveTextContent(
      "対策方法07ページ",
    );
    expect(container.querySelector("[data-report-page-pending]")).toBeNull();
    expect(screen.getByText("ページ")).toBeInTheDocument();
    expect(container.querySelector("[data-report-pagination]")).toHaveAttribute(
      "data-report-pagination",
      '{"finding-1":5,"remediation-1":7}',
    );
  });
  it("本文のコードブロックの言語を読み込むまでは、PDF の描画が待つ data-report-ready を付けない", async () => {
    const { container } = render(
      <ReportRoot>
        <ReportHtml markdown={"```nginx\nserver { listen 80; }\n```"} />
      </ReportRoot>,
    );
    const root = container.querySelector(".report-preview-root");
    expect(root).not.toHaveAttribute("data-report-ready");

    await vi.waitFor(() => expect(root).toHaveAttribute("data-report-ready"));
    // 色は行の要素の範囲で付ける（Acrobat で空白と改行を保ってコピーするため）
    expect(screen.getByText("server { listen 80; }")).toHaveAttribute(
      "data-code-tokens",
      "report-code-title:0-6 report-code-number:9-15 report-code-number:16-18",
    );
  });
});
