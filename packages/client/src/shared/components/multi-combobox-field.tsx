import { Command } from "cmdk";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Popover } from "radix-ui";
import type React from "react";
import { useCallback, useRef, useState } from "react";
import { useDialogContainer } from "../hooks/use-dialog-container";
import { animateChildren } from "../utils/animate-children";
import {
  type ComboboxOption,
  comboboxContentClass,
  comboboxEmptyClass,
  comboboxInputClass,
  itemClass,
  matchLabel,
} from "./combobox-field";
import { FieldLabel, FieldMessages, useFieldA11y } from "./field";
import { chipClass, fieldFrameClass, insetFocusRingClass } from "./styles";

interface MultiComboboxFieldProps {
  label: React.ReactNode;
  /** react-hook-form の field.ref。検証エラーのときにフォーカスを移す */
  ref?: React.Ref<HTMLButtonElement>;
  required?: boolean;
  description?: React.ReactNode;
  error?: string;
  className?: string;
  id?: string;
  options: readonly ComboboxOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  /** 一覧を閉じたとき。react-hook-form の Controller の onBlur を渡す */
  onBlur?: () => void;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
}

/**
 * 検索しながら複数選ぶ欄。選んだ値は欄の中に×で削除できるブロックとして並べる。
 * 一覧は選んでも開いたままにし、空の検索欄で Backspace を押すと最後のブロックを削除する。
 *
 * @example
 * <Controller control={control} name="attributeIds" render={({ field }) => (
 *   <MultiComboboxField label="属性" ref={field.ref} options={options} value={field.value}
 *     onChange={field.onChange} onBlur={field.onBlur} />
 * )} />
 */
export const MultiComboboxField: React.FC<MultiComboboxFieldProps> = ({
  label,
  ref,
  required,
  description,
  error,
  className,
  id,
  options,
  value,
  onChange,
  onBlur,
  placeholder = "選択",
  emptyText = "一致する項目はありません。",
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [anchorRef, dialogContainer] = useDialogContainer();
  // 選んだ項目が加わる位置・外れた項目を見せる
  const frameRef = useCallback(
    (frame: HTMLDivElement | null) => {
      anchorRef(frame);
      return animateChildren(frame);
    },
    [anchorRef],
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const { a11y, descriptionId, errorId } = useFieldA11y({ id, required, description, error });
  // 一覧に無い値（削除済みなど）はブロックに出さない
  const selected = value.flatMap((v) => options.find((option) => option.value === v) ?? []);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      onBlur?.();
    }
  };

  // ×のボタンはブロックと一緒に消えるので、次のブロックの×か、無ければ一覧を開くボタンへフォーカスを移す
  const remove = (optionValue: string) => {
    const index = selected.findIndex((option) => option.value === optionValue);
    const nextValue = selected[index + 1]?.value;
    onChange(value.filter((v) => v !== optionValue));
    const container = triggerRef.current?.parentElement;
    const next = nextValue
      ? container?.querySelector<HTMLElement>(`[data-chip-remove="${CSS.escape(nextValue)}"]`)
      : null;
    if (container?.contains(document.activeElement)) (next ?? triggerRef.current)?.focus();
  };

  const toggle = (optionValue: string) => {
    onChange(
      value.includes(optionValue)
        ? value.filter((v) => v !== optionValue)
        : [...value, optionValue],
    );
    setQuery("");
  };

  return (
    <div className={className ?? "w-full"}>
      <FieldLabel htmlFor={a11y.id} label={label} required={required} description={description} />
      <Popover.Root open={open} onOpenChange={handleOpenChange}>
        <Popover.Anchor asChild>
          <div
            ref={frameRef}
            className={`${fieldFrameClass} flex min-h-9 w-full flex-wrap items-center gap-1 px-2 py-1 text-sm`}
          >
            {selected.map((option) => (
              <span key={option.value} className={`${chipClass} gap-0.5 pr-0.5 pl-1.5`}>
                {option.label}
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`${option.label} を削除`}
                  data-chip-remove={option.value}
                  onClick={() => remove(option.value)}
                  className={`inline-flex size-5 cursor-pointer items-center justify-center rounded-sm hover:bg-surface-hover hover:text-text-primary ${insetFocusRingClass} disabled:cursor-not-allowed`}
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </span>
            ))}
            <Popover.Trigger asChild>
              <button
                ref={(element) => {
                  triggerRef.current = element;
                  if (typeof ref === "function") ref(element);
                  else if (ref) ref.current = element;
                }}
                type="button"
                disabled={disabled}
                // 一覧を開かずに Tab で抜けたときも検証する。開いている間は閉じたときに呼ぶ
                onBlur={() => {
                  if (!open) onBlur?.();
                }}
                className="flex min-h-6 min-w-24 flex-1 cursor-pointer items-center justify-between gap-2 px-1 text-left focus:outline-hidden disabled:cursor-not-allowed"
                {...a11y}
              >
                <span className="text-text-secondary">{placeholder}</span>
                <ChevronsUpDown
                  className="size-4 shrink-0 text-text-secondary"
                  aria-hidden="true"
                />
              </button>
            </Popover.Trigger>
          </div>
        </Popover.Anchor>
        <Popover.Portal container={dialogContainer}>
          <Popover.Content
            align="start"
            sideOffset={4}
            collisionPadding={8}
            className={comboboxContentClass}
          >
            <Command label="検索" filter={matchLabel}>
              <Command.Input
                value={query}
                onValueChange={setQuery}
                onKeyDown={(event) => {
                  const last = selected.at(-1);
                  if (event.key === "Backspace" && query === "" && last) remove(last.value);
                }}
                placeholder="検索"
                className={comboboxInputClass}
              />
              <Command.List className="max-h-64 overflow-y-auto p-1">
                <Command.Empty className={comboboxEmptyClass}>{emptyText}</Command.Empty>
                {options.map((option) => (
                  <Command.Item
                    key={option.value}
                    value={`option:${option.value}`}
                    keywords={[option.label]}
                    onSelect={() => toggle(option.value)}
                    aria-checked={value.includes(option.value)}
                    data-no-hover-bar
                    className={itemClass}
                  >
                    <Check
                      className={`size-4 shrink-0 ${value.includes(option.value) ? "" : "invisible"}`}
                      aria-hidden="true"
                    />
                    {option.label}
                  </Command.Item>
                ))}
              </Command.List>
            </Command>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <FieldMessages
        description={description}
        descriptionId={descriptionId}
        error={error}
        errorId={errorId}
      />
    </div>
  );
};
