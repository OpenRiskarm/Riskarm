import {
  TEST_PROGRESS_LABELS,
  TEST_RESULT_LABELS,
  type TestProgress,
  type TestResult,
  testProgressValues,
  testResultValues,
  UNASSIGNED_ASSIGNEE,
} from "@riskarm/shared";
import { createParser, parseAsStringLiteral } from "nuqs";
import type React from "react";
import { ComboboxField } from "../../../shared/components/combobox-field";
import { missingOptionLabel } from "../../../shared/components/data-table";
import { SelectField } from "../../../shared/components/field";
import {
  PROGRESS_ICONS,
  PROGRESS_TEXT,
  RESULT_STYLES,
} from "../../../shared/components/test-status";
import {
  digitShortcutHints,
  type GridPosition,
  type GridShortcut,
} from "../../../shared/hooks/use-grid-navigation";
import { assigneeOptions } from "../../users/assignee-options";
import { useUserOptionsQuery } from "../../users/use-users";
import type { TestItemFields } from "../api";

/**
 * 診断項目の表で共通のキー操作。結果は数字キー、進捗は Shift と数字キー（並びは選択肢の定義順）。
 * run には変更内容と、読み上げに使う「結果を「…」」の形の文を渡す
 */
export function statusShortcuts(
  run: (position: GridPosition, patch: Partial<TestItemFields>, label: string) => void,
): GridShortcut[] {
  return [
    ...testResultValues.map((result, index) => ({
      code: `Digit${index + 1}`,
      keys: `${index + 1}`,
      label: `結果を「${TEST_RESULT_LABELS[result]}」にする`,
      run: (position: GridPosition) =>
        run(position, { result }, `結果を「${TEST_RESULT_LABELS[result]}」`),
    })),
    ...testProgressValues.map((progress, index) => ({
      code: `Digit${index + 1}`,
      shift: true,
      keys: `Shift+${index + 1}`,
      label: `進捗を「${TEST_PROGRESS_LABELS[progress]}」にする`,
      run: (position: GridPosition) =>
        run(position, { progress }, `進捗を「${TEST_PROGRESS_LABELS[progress]}」`),
    })),
  ];
}

/** statusShortcuts の要約。useGridNavigation の hintShortcuts に渡す */
export const STATUS_SHORTCUT_HINTS = digitShortcutHints(
  { label: "結果", count: testResultValues.length },
  { label: "進捗", count: testProgressValues.length },
);

/** 進捗・結果の選択肢。tone と icon は値を示す StatusLabel と同じ色と形 */
export const PROGRESS_OPTIONS = testProgressValues.map((value) => ({
  value,
  label: TEST_PROGRESS_LABELS[value],
  icon: PROGRESS_ICONS[value],
  tone: PROGRESS_TEXT[value],
}));

export const RESULT_OPTIONS = testResultValues.map((value) => ({
  value,
  label: TEST_RESULT_LABELS[value],
  icon: RESULT_STYLES[value].icon,
  tone: RESULT_STYLES[value].text,
}));

export const OptionList: React.FC<{ options: readonly { value: string; label: string }[] }> = ({
  options,
}) => (
  <>
    {options.map((option) => (
      <option key={option.value} value={option.value}>
        {option.label}
      </option>
    ))}
  </>
);

/** 進捗・結果・担当の条件を URL に持つ parser。nuqs の useQueryStates に渡す */
export const TEST_STATUS_FILTER_PARSERS = {
  progress: parseAsStringLiteral(testProgressValues),
  result: parseAsStringLiteral(testResultValues),
  /** 担当者の id（正の整数）か、未割当の "none"。それ以外の値は条件にしない */
  assigneeUserId: createParser({
    parse: (value) =>
      value === UNASSIGNED_ASSIGNEE ||
      (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)))
        ? value
        : null,
    serialize: (value: string) => value,
  }),
};

export interface TestStatusFilterValues {
  progress: TestProgress | null;
  result: TestResult | null;
  assigneeUserId: string | null;
}

interface TestStatusFiltersProps {
  value: TestStatusFilterValues;
  onChange: (patch: Partial<TestStatusFilterValues>) => void;
}

/** マトリクスの進捗・結果・担当の条件 */
export const TestStatusFilters: React.FC<TestStatusFiltersProps> = ({ value, onChange }) => {
  const users = useUserOptionsQuery();
  const options = [{ value: "", label: "すべて" }, ...assigneeOptions(users.data ?? [])];
  // URL の id が候補に無くても（読み込み中、削除済みなど）条件が入っていることを示す
  if (value.assigneeUserId && !options.some((option) => option.value === value.assigneeUserId)) {
    options.push({ value: value.assigneeUserId, label: missingOptionLabel("担当者", users) });
  }
  return (
    <>
      <SelectField
        compact
        label="進捗"
        value={value.progress ?? ""}
        onChange={(event) =>
          onChange({ progress: (event.target.value || null) as TestProgress | null })
        }
      >
        <option value="">すべて</option>
        <OptionList options={PROGRESS_OPTIONS} />
      </SelectField>
      <SelectField
        compact
        label="結果"
        value={value.result ?? ""}
        onChange={(event) =>
          onChange({ result: (event.target.value || null) as TestResult | null })
        }
      >
        <option value="">すべて</option>
        <OptionList options={RESULT_OPTIONS} />
      </SelectField>
      {/* 長い名前の担当者がいても条件の欄がツールバーの 1 行に収まるよう、幅を抑えて省略する。
          clearable の「なし」は未割当と紛らわしいので、「すべて」を先頭に置く */}
      <ComboboxField
        label="担当者"
        size="compact"
        triggerProps={{ className: "w-32" }}
        options={options}
        value={value.assigneeUserId ?? ""}
        onChange={(next) => onChange({ assigneeUserId: next || null })}
      />
    </>
  );
};
