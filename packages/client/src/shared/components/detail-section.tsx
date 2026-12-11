import type React from "react";
import { MarkdownViewer } from "./markdown-viewer";
import { SectionContent, SectionHeading } from "./section-heading";

/** 詳細画面の本文の節。見出しの下に線を引いて区切る */
export const DetailSection: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section>
    <SectionHeading className="mb-3 border-b border-border pb-1 text-base font-semibold text-balance text-text-primary">
      {title}
    </SectionHeading>
    <SectionContent>{children}</SectionContent>
  </section>
);

/** 空欄の表示 */
export const emptyValue = <p className="text-sm text-text-secondary">-</p>;

/** Markdown の本文。空なら「-」 */
export const MarkdownOrEmpty: React.FC<{ content: string }> = ({ content }) =>
  content ? <MarkdownViewer content={content} /> : emptyValue;
