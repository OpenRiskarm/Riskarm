import type React from "react";
import { createContext, useContext } from "react";

export type HeadingLevel = 2 | 3 | 4 | 5 | 6;

/** 見出しのレベルを 1 つ下げる。h6 で止める */
export const nextHeadingLevel = (level: HeadingLevel): HeadingLevel =>
  Math.min(level + 1, 6) as HeadingLevel;

/**
 * その場所に置く見出しのレベル。題名が h1 のページの中は 2、題名が h2 の SidePanel・ModalDialog の中は 3。
 * 節の中身は SectionContent が 1 つ下げる。節の部品は置かれた場所を気にせず SectionHeading を使い、
 * Markdown の本文（MarkdownViewer・報告書の ReportHtml）の `#` もこのレベルから描く
 */
export const SectionHeadingLevelContext = createContext<HeadingLevel>(2);

/** 置かれた場所に合わせたレベルの見出し */
export const SectionHeading: React.FC<React.ComponentProps<"h2">> = (props) => {
  const Heading = `h${useContext(SectionHeadingLevelContext)}` as const;
  return <Heading {...props} />;
};

/** 節の見出しの下の中身。中の見出し（SectionHeading と Markdown の見出し）を節の見出しの 1 つ下にする */
export const SectionContent: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SectionHeadingLevelContext value={nextHeadingLevel(useContext(SectionHeadingLevelContext))}>
    {children}
  </SectionHeadingLevelContext>
);
