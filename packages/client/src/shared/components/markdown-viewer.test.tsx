// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownViewer } from "./markdown-viewer";

describe("MarkdownViewer", () => {
  it("renders markdown text as formatted HTML", () => {
    const { container } = render(<MarkdownViewer content="# 見出し\n**強調テキスト**" />);
    // ページの中では `#` を節の見出しのレベル（h2）で描く
    expect(container.querySelector("h2")).toHaveTextContent("見出し");
    expect(container.querySelector("strong")).toHaveTextContent("強調テキスト");
  });

  it("sanitizes script tags to prevent XSS", () => {
    const { container } = render(
      <MarkdownViewer content={'テキスト<script>alert("XSS")</script>'} />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container).toHaveTextContent("テキスト");
  });

  it("sanitizes onerror and event handlers on img tags", () => {
    const { container } = render(<MarkdownViewer content={'<img src="x" onerror="alert(1)" />'} />);
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("onerror")).toBeNull();
  });

  it("sanitizes javascript: URLs in links", () => {
    const { container } = render(
      <MarkdownViewer content={'[危険なリンク](javascript:alert("XSS"))'} />,
    );
    const link = container.querySelector("a");
    // DOMPurify completely removes dangerous javascript: href attribute
    expect(link?.getAttribute("href")).toBeNull();
  });

  it("safely handles parsing and strips malicious svg event handlers", () => {
    const { container } = render(<MarkdownViewer content={'<svg onload="alert(1)">'} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("onload")).toBeFalsy();
  });
});
