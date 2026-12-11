import type { LucideIcon } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { useId } from "react";
import { insetFocusRingClass, segmentedControlBoxClasses } from "./styles";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** アイコンとラベルの文字色。項目の選択中・未選択の文字色より優先する */
  toneClass?: string;
}

type SegmentedControlName =
  /** 上に表示する見出し。表示しないときは aria-label で名前を付ける */
  { label: string; "aria-label"?: never } | { "aria-label": string; label?: never };

type SegmentedControlProps<T extends string> = SegmentedControlName & {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  disabled?: boolean;
  /** sm は Markdown エディタのツールバーなど h-7 の並びに合わせる */
  size?: "sm" | "md";
};

/**
 * 押した時点で反映する 2〜5 個の選択肢。矢印キーはフォーカスを移すだけなので、選ぶたびに保存する欄にも使える。
 * 読み上げでは radio と aria-checked になる。
 */
export function SegmentedControl<T extends string>({
  label,
  "aria-label": ariaLabel,
  value,
  onChange,
  options,
  disabled = false,
  size = "md",
}: SegmentedControlProps<T>) {
  const labelId = useId();
  const box = segmentedControlBoxClasses(size);
  const group = (
    <ToggleGroup.Root
      type="single"
      value={value}
      // 選択中の項目をもう一度押すと "" が渡るので、選択を外さずに無視する
      onValueChange={(next) => next && onChange(next as T)}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-labelledby={label ? labelId : undefined}
      className={`${box.root} max-w-full w-fit overflow-hidden rounded-sm border-border-input`}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className={`${box.item} selection-bar-bottom cursor-pointer border-border-input text-text-secondary transition-colors duration-fast ${insetFocusRingClass} enabled:not-aria-checked:hover:bg-row-hover enabled:not-aria-checked:hover:text-text-primary aria-checked:selection-bar-on aria-checked:bg-selected aria-checked:text-text-primary disabled:cursor-not-allowed disabled:opacity-60 ${option.value === value ? box.checkedItem : ""}`}
        >
          {/* contents なので並びは項目の flex のまま。色だけを項目の文字色の上に重ねる */}
          <span className={`contents ${option.toneClass ?? ""}`}>
            {option.icon && <option.icon className="size-4 shrink-0" aria-hidden="true" />}
            {option.label}
          </span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
  if (!label) return group;
  return (
    <div className="flex flex-col gap-1.5">
      <span id={labelId} className="text-sm font-medium text-text-primary">
        {label}
      </span>
      {group}
    </div>
  );
}
