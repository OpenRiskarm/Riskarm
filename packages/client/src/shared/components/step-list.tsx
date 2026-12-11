import type React from "react";

interface StepListProps<T> {
  steps: readonly T[];
  /** 報告書用。番号と余白は紙面の CSS に任せる */
  print?: boolean;
  /** 手順の中身。画面は MarkdownViewer、報告書は ReportHtml で本文を描く */
  children: (step: T) => React.ReactNode;
}

/** 番号付きの手順の表示（再現手順、遷移フローのステップ） */
export function StepList<T>({ steps, print = false, children }: StepListProps<T>) {
  return (
    <ol
      className={
        print ? undefined : "list-decimal flex flex-col gap-2 pl-6 text-sm text-text-primary"
      }
    >
      {steps.map((step, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 手順は保存した順に並び、同じ内容の手順もある
        <li key={index}>{children(step)}</li>
      ))}
    </ol>
  );
}
