import {
  TEST_PROGRESS_LABELS,
  TEST_RESULT_LABELS,
  type TestProgress,
  type TestResult,
} from "@riskarm/shared";
import {
  Ban,
  Check,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleMinus,
  CircleQuestionMark,
  type LucideIcon,
  Minus,
  TriangleAlert,
} from "lucide-react";
import type React from "react";
import { StatusLabel } from "./status-label";

/** 進捗の形。色を見分けにくくても形で区別できるようにする */
export const PROGRESS_ICONS: Record<TestProgress, LucideIcon> = {
  NOT_STARTED: CircleDashed,
  WIP: CircleDot,
  COMPLETED: CircleCheck,
  BLOCKED: Ban,
  SKIPPED: CircleMinus,
};

export const PROGRESS_TEXT: Record<TestProgress, string> = {
  NOT_STARTED: "text-progress-not-started-text",
  WIP: "text-progress-in-progress-text",
  COMPLETED: "text-progress-done-text",
  BLOCKED: "text-progress-blocked-text",
  SKIPPED: "text-progress-skipped-text",
};

interface ResultStyle {
  text: string;
  /** マトリクスのセルの背景 */
  cell: string;
  /** 色を見分けにくくても結果が分かるよう、色と組み合わせる形 */
  icon: LucideIcon;
}

export const RESULT_STYLES: Record<TestResult, ResultStyle> = {
  UNDETERMINED: {
    text: "text-result-unjudged-text",
    cell: "border border-border bg-surface-sunken",
    icon: Minus,
  },
  PASSED: {
    text: "text-result-pass-text",
    cell: "bg-result-pass/25",
    icon: Check,
  },
  SUSPICIOUS: {
    text: "text-result-suspicious-text",
    cell: "bg-result-suspicious/30",
    icon: CircleQuestionMark,
  },
  VULNERABLE: {
    text: "text-result-vulnerable-text",
    cell: "bg-result-vulnerable/35",
    icon: TriangleAlert,
  },
};

export const ProgressLabel: React.FC<{ progress: TestProgress }> = ({ progress }) => (
  <StatusLabel
    label={TEST_PROGRESS_LABELS[progress]}
    tone={PROGRESS_TEXT[progress]}
    mark={PROGRESS_ICONS[progress]}
  />
);

export const ResultLabel: React.FC<{ result: TestResult }> = ({ result }) => (
  <StatusLabel
    label={TEST_RESULT_LABELS[result]}
    tone={RESULT_STYLES[result].text}
    mark={RESULT_STYLES[result].icon}
  />
);

/** 結果の色の付いた見本。マトリクスのセルと凡例で使う */
export const ResultSwatch: React.FC<{ result: TestResult; size: "cell" | "legend" }> = ({
  result,
  size,
}) => {
  const style = RESULT_STYLES[result];
  return (
    <span
      className={`flex items-center justify-center ${style.cell} ${
        size === "cell" ? "size-9" : "size-4"
      }`}
    >
      <style.icon
        className={`${style.text} ${size === "cell" ? "size-4" : "size-3"}`}
        strokeWidth={size === "cell" ? 2.5 : 3}
      />
    </span>
  );
};

/** 進捗の色の付いたアイコン。マトリクスのセルと凡例で使う */
export const ProgressMark: React.FC<{ progress: TestProgress; size: "cell" | "legend" }> = ({
  progress,
  size,
}) => {
  const Icon = PROGRESS_ICONS[progress];
  return <Icon className={`${PROGRESS_TEXT[progress]} ${size === "cell" ? "size-5" : "size-4"}`} />;
};
