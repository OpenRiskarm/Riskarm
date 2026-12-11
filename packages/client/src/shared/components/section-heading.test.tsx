import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DetailSection } from "./detail-section";
import { MarkdownViewer } from "./markdown-viewer";
import { ModalDialog } from "./modal-dialog";
import { SidePanel } from "./side-panel";
import { UiProvider } from "./ui-provider";

describe("節の見出しのレベル", () => {
  it("ページの中では h2、SidePanel と ModalDialog の中では h3 にする", () => {
    render(
      <UiProvider>
        <DetailSection title="ページの節">本文</DetailSection>
        <SidePanel title="パネル" onClose={vi.fn()}>
          <DetailSection title="パネルの節">本文</DetailSection>
        </SidePanel>
        <ModalDialog aria-label="ダイアログ" onDismiss={vi.fn()}>
          <DetailSection title="ダイアログの節">本文</DetailSection>
        </ModalDialog>
      </UiProvider>,
    );

    expect(screen.getByRole("heading", { level: 2, name: "ページの節" })).toBeVisible();
    const panel = screen.getByRole("complementary", { name: "パネル" });
    expect(within(panel).getByRole("heading", { level: 3, name: "パネルの節" })).toBeVisible();
    const dialog = screen.getByRole("dialog", { name: "ダイアログ" });
    expect(within(dialog).getByRole("heading", { level: 3, name: "ダイアログの節" })).toBeVisible();
  });

  it("節の中の見出しと Markdown の見出しを、節の見出しの 1 つ下にする", () => {
    render(
      <UiProvider>
        <DetailSection title="外の節">
          <DetailSection title="内の節">本文</DetailSection>
          <MarkdownViewer content="# 本文の見出し" />
        </DetailSection>
      </UiProvider>,
    );

    expect(screen.getByRole("heading", { level: 2, name: "外の節" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 3, name: "内の節" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 3, name: "本文の見出し" })).toBeVisible();
  });
});
