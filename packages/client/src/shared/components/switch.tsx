import { Check, Minus } from "lucide-react";
import { Switch as SwitchPrimitive } from "radix-ui";
import type React from "react";
import { useId } from "react";
import { focusRingClass } from "./styles";

/** Switch と TriStateSwitch の地。オンの色は状態の属性に合わせて使う側で付ける */
const switchTrackClass = `inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-border-input bg-surface-strong p-px transition-colors duration-fast motion-reduce:transition-none ${focusRingClass}`;
/** Switch と TriStateSwitch のつまみ。位置と色は状態の属性に合わせて使う側で付ける */
const switchThumbClass =
  "size-4 rounded-full bg-text-secondary transition-transform duration-fast motion-reduce:transition-none";

interface SwitchProps {
  label: React.ReactNode;
  /** 同じ表示名の Switch が並ぶとき、読み上げで区別する名前 */
  "aria-label"?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Switch の下に出す文。切り替えられない理由など */
  description?: string;
  className?: string;
}

/** 切り替えた時点で反映する真偽値。ラベルを押しても切り替わる */
export const Switch: React.FC<SwitchProps> = ({
  label,
  "aria-label": ariaLabel,
  checked,
  onCheckedChange,
  disabled = false,
  description,
  className = "",
}) => {
  const id = useId();
  const descriptionId = `${id}-description`;
  // 説明は折り返して Switch の下の行に置く
  return (
    <div className={`inline-flex min-h-8 flex-wrap items-center gap-x-2 ${className}`}>
      <SwitchPrimitive.Root
        id={id}
        aria-label={ariaLabel}
        aria-describedby={description ? descriptionId : undefined}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className={`peer ${switchTrackClass} aria-checked:border-accent-strong aria-checked:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60`}
      >
        <SwitchPrimitive.Thumb
          className={`block ${switchThumbClass} data-[state=checked]:translate-x-4 data-[state=checked]:bg-on-accent`}
        />
      </SwitchPrimitive.Root>
      <label
        htmlFor={id}
        className="cursor-pointer text-sm text-text-primary peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
      >
        {label}
      </label>
      {description && (
        <p id={descriptionId} className="w-full text-xs text-text-secondary">
          {description}
        </p>
      )}
    </div>
  );
};

interface TriStateSwitchProps
  extends Omit<React.ComponentProps<"button">, "type" | "aria-pressed"> {
  /** 全件なら true、一部なら "mixed"、なしなら false */
  pressed: boolean | "mixed";
  /** true ならすべて選び、false ならすべて外す。ON 以外で押すと true、ON で押すと false */
  onPressedChange: (pressed: boolean) => void;
  "aria-label": string;
}

/**
 * まとめて選ぶ 3 状態のトグル（aria-pressed）。つまみの位置（左・中央・右）とアイコン（なし・横線・チェック）と
 * 色で OFF・一部・ON を区別する。roving tabindex の項目にできるよう、受け取った属性は button に渡す
 */
export const TriStateSwitch: React.FC<TriStateSwitchProps> = ({
  pressed,
  onPressedChange,
  onClick,
  className = "",
  ...props
}) => {
  const state = pressed === "mixed" ? "mixed" : pressed ? "on" : "off";
  return (
    <button
      type="button"
      aria-pressed={pressed}
      data-state={state}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        onPressedChange(pressed !== true);
      }}
      className={`group ${switchTrackClass} data-[state=mixed]:border-accent-strong data-[state=on]:border-accent-strong data-[state=on]:bg-accent-strong ${className}`}
    >
      <span
        aria-hidden="true"
        className={`flex items-center justify-center ${switchThumbClass} group-data-[state=mixed]:translate-x-2 group-data-[state=mixed]:bg-accent-strong group-data-[state=mixed]:text-on-accent group-data-[state=on]:translate-x-4 group-data-[state=on]:bg-on-accent group-data-[state=on]:text-accent-strong`}
      >
        {state === "on" && <Check className="size-3" strokeWidth={3} />}
        {state === "mixed" && <Minus className="size-3" strokeWidth={3} />}
      </span>
    </button>
  );
};
