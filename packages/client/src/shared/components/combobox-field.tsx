import { Command } from "cmdk";
import { Check, ChevronsUpDown, Plus, Search } from "lucide-react";
import { Popover } from "radix-ui";
import type React from "react";
import { useEffect, useState } from "react";
import { useDialogContainer } from "../hooks/use-dialog-container";
import { FieldLabel, FieldMessages, useFieldA11y } from "./field";
import {
  compactFieldClass,
  fieldClass,
  fieldHeightClass,
  filterFieldBaseClass,
  focusRingClass,
  popoverPanelClass,
} from "./styles";

export interface ComboboxOption {
  value: string;
  label: string;
}

/** 値と表示名が同じ選択肢（freeText の欄の候補） */
export const toTextOptions = (values: readonly string[]): ComboboxOption[] =>
  values.map((value) => ({ value, label: value }));

interface ComboboxFieldProps {
  /** 省略したときは aria-label で名前を付ける */
  label?: React.ReactNode;
  /** 名前の後ろに選択中の表示名を続けて読み上げる */
  "aria-label"?: string;
  /** react-hook-form の field.ref。検証エラーのときにフォーカスを移す */
  ref?: React.Ref<HTMLButtonElement>;
  required?: boolean;
  description?: React.ReactNode;
  error?: string;
  className?: string;
  id?: string;
  options: readonly ComboboxOption[];
  value: string | null;
  onChange: (value: string) => void;
  /** 一覧を閉じたとき。react-hook-form の Controller の onBlur を渡す */
  onBlur?: () => void;
  placeholder?: string;
  emptyText?: string;
  /** 渡すと、一致する項目が無い入力を新規作成できる。引数は前後の空白を除いた入力 */
  onCreate?: (query: string) => void;
  /**
   * 値が表示名そのものの自由入力の欄（分類・メソッドなど）。選択肢に無い現在の値も表示し、
   * onCreate を省略すると、新規作成で入力をそのまま値にする
   */
  freeText?: boolean;
  /** 任意の欄。先頭の「なし」で空文字の値にできる */
  clearable?: boolean;
  disabled?: boolean;
  /**
   * フォーカスを残したまま一覧を開けなくする。保存中など、押せない間もキーボードの位置を失わせたくない欄に使う。
   * disabled と同じ見た目にする
   */
  "aria-disabled"?: boolean;
  autoFocus?: boolean;
  /**
   * compact はツールバーの欄（h-8）で、ラベルを左に置く。幅は triggerProps の className で決める。
   * sm は表の見出しの下の検索欄（h-7 text-xs）の大きさ
   */
  size?: "md" | "compact" | "sm";
  /**
   * 一覧の検索欄として使う。入力した文字を onCreate に渡す項目を「〇〇で検索」として候補より先に置き、
   * Enter と、入力したまま欄の外を押したときに確定する（Esc では確定しない）
   */
  search?: boolean;
  /**
   * 一覧の幅。content は最も長い候補に合わせてトリガーより広げる。
   * trigger はトリガーと同じ幅にし、長い候補（URL など）を折り返す
   */
  listWidth?: "content" | "trigger";
  /** トリガーのボタンに付ける class と data 属性（検索の条件が入っていることを示す data-active など） */
  triggerProps?: { className?: string } & { [key: `data-${string}`]: true | undefined };
}

const NONE_OPTION: ComboboxOption = { value: "", label: "なし" };

/**
 * 検索しながら選ぶ選択欄。選択肢が多いときや、その場で新規作成させたいときに使う。
 * react-hook-form では Controller の field から value / onChange / onBlur を渡す。
 *
 * @example
 * <Controller control={control} name="perspectiveId" render={({ field, fieldState }) => (
 *   <ComboboxField label="診断観点" required options={options} value={field.value}
 *     onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message}
 *     onCreate={(title) => createPerspective.mutate({ title })} />
 * )} />
 */
export const ComboboxField: React.FC<ComboboxFieldProps> = ({
  label,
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
  onCreate,
  freeText = false,
  clearable = false,
  disabled = false,
  autoFocus,
  size = "md",
  search = false,
  listWidth = "content",
  triggerProps,
  "aria-label": ariaLabel,
  "aria-disabled": ariaDisabled = false,
  ref,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [anchorRef, dialogContainer] = useDialogContainer();
  const { a11y, descriptionId, errorId } = useFieldA11y({ id, required, description, error });
  const labelId = `${a11y.id}-label`;
  const valueId = `${a11y.id}-value`;
  const hasCurrentValue = options.some((option) => option.value === value);
  const shownOptions = [
    ...(clearable ? [NONE_OPTION] : []),
    ...options,
    ...(freeText && value && !hasCurrentValue ? [{ value, label: value }] : []),
  ];
  const selected = shownOptions.find((option) => option.value === value);
  const create = onCreate ?? (freeText ? onChange : undefined);
  const trimmedQuery = query.trim();
  // 大文字小文字まで一致する候補を優先する（ユーザー名は大文字小文字を区別して登録できる）
  const exactMatch =
    trimmedQuery === ""
      ? undefined
      : (shownOptions.find((option) => option.label === trimmedQuery) ??
        shownOptions.find((option) => option.label.toLowerCase() === trimmedQuery.toLowerCase()));
  // 一致する候補を先頭に描き、Enter で選ばれる候補（cmdk の先頭）と欄の外を押したときの候補をそろえる
  const orderedOptions = exactMatch
    ? [exactMatch, ...shownOptions.filter((option) => option !== exactMatch)]
    : shownOptions;
  const canCreate = create !== undefined && trimmedQuery !== "" && exactMatch === undefined;

  // 入力に一致する候補があれば、Enter で入力途中の文字列を値にしないよう新規作成を末尾に置く。
  // 検索欄では、入力した文字での検索を Enter の既定にする
  const createFirst =
    search || !shownOptions.some((option) => matchLabel("", trimmedQuery, [option.label]));
  const createItem = canCreate && (
    <Command.Item
      // 入力が何であっても候補に残す
      forceMount
      // 一致する候補と同じ順位にし、表示の順を描画の順で決める
      keywords={[trimmedQuery]}
      value={`create:${trimmedQuery}`}
      onSelect={() => {
        create(trimmedQuery);
        handleOpenChange(false);
      }}
      data-no-hover-bar
      className={itemClass}
    >
      {search ? (
        <>
          <Search className="size-4 shrink-0" aria-hidden="true" />「{trimmedQuery}」で検索
        </>
      ) : (
        <>
          <Plus className="size-4 shrink-0" aria-hidden="true" />「{trimmedQuery}」を新規作成
        </>
      )}
    </Command.Item>
  );

  const handleOpenChange = (next: boolean) => {
    if (next && ariaDisabled) return;
    setOpen(next);
    if (!next) {
      setQuery("");
      onBlur?.();
    }
  };

  // 開いたまま aria-disabled になったら（保存が始まったときなど）閉じる。戻ったときに一覧を開き直さない
  useEffect(() => {
    if (!ariaDisabled || !open) return;
    setOpen(false);
    setQuery("");
    onBlur?.();
  }, [ariaDisabled, open, onBlur]);

  const choose = (nextValue: string) => {
    onChange(nextValue);
    handleOpenChange(false);
  };

  const compact = size === "compact";
  const labelElement = label && (
    <FieldLabel
      htmlFor={a11y.id}
      labelId={labelId}
      label={label}
      required={required}
      description={description}
      inline={compact}
    />
  );
  const popover = (
    <Popover.Root open={open && !ariaDisabled} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <button
          ref={(element) => {
            anchorRef(element);
            if (typeof ref === "function") ref(element);
            else if (ref) ref.current = element;
          }}
          type="button"
          disabled={disabled}
          aria-disabled={ariaDisabled || undefined}
          // biome-ignore lint/a11y/noAutofocus: 非モーダルのパネルを開いたときに最初の欄へ移すために呼び出し側が渡す
          autoFocus={autoFocus}
          aria-label={ariaLabel && selected ? `${ariaLabel} ${selected.label}` : ariaLabel}
          // button の名前は label だけになるので、選択中の表示名を続けて読み上げる
          aria-labelledby={label && !ariaLabel && selected ? `${labelId} ${valueId}` : undefined}
          // 一覧を開かずに Tab で抜けたときも検証する。開いている間は閉じたときに呼ぶ
          onBlur={() => {
            if (!open) onBlur?.();
          }}
          {...triggerProps}
          className={`${TRIGGER_SIZE_CLASS[size]} flex items-center justify-between text-left cursor-pointer ${triggerProps?.className ?? ""}`}
          {...a11y}
        >
          <span id={valueId} className={`truncate ${selected ? "" : "text-text-secondary"}`}>
            {selected?.label ?? placeholder}
          </span>
          <ChevronsUpDown
            className={`${size === "sm" ? "size-3.5" : "size-4"} shrink-0 text-text-secondary`}
            aria-hidden="true"
          />
        </button>
      </Popover.Trigger>
      <Popover.Portal container={dialogContainer}>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={
            listWidth === "trigger" ? comboboxTriggerWidthContentClass : comboboxContentClass
          }
          // Enter と同じく、表示名と一致する入力は候補の値で確定する
          onInteractOutside={() => {
            if (!search) return;
            if (exactMatch) onChange(exactMatch.value);
            else if (canCreate) create(trimmedQuery);
          }}
        >
          {/* 入力欄の名前は cmdk が label から aria-labelledby で付ける */}
          <Command label="検索" filter={matchLabel}>
            <Command.Input
              value={query}
              onValueChange={setQuery}
              // 一覧の検索語の上限（サーバーの textFilterSchema）に合わせる
              maxLength={search ? 200 : undefined}
              placeholder="検索"
              className={size === "sm" ? comboboxCompactInputClass : comboboxInputClass}
            />
            <Command.List className="max-h-64 overflow-y-auto p-1">
              <Command.Empty className={comboboxEmptyClass}>{emptyText}</Command.Empty>
              {createFirst && createItem}
              {orderedOptions.map((option) => (
                <Command.Item
                  key={option.value}
                  // cmdk は空文字の値を選択状態にできないので接頭辞を付ける（送る値は onSelect の option.value）
                  value={`option:${option.value}`}
                  keywords={[option.label]}
                  onSelect={() => choose(option.value)}
                  aria-checked={option.value === value}
                  data-no-hover-bar
                  className={itemClass}
                >
                  <Check
                    className={`size-4 shrink-0 ${option.value === value ? "" : "invisible"}`}
                    aria-hidden="true"
                  />
                  {option.label}
                </Command.Item>
              ))}
              {!createFirst && createItem}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
  return (
    <div className={className ?? (compact ? "" : "w-full")}>
      {/* ツールバーの欄は SelectField の compact と同じく、ラベルを左に置いて1行に収める */}
      {compact && labelElement ? (
        <div className="flex items-center gap-1.5">
          {labelElement}
          {popover}
        </div>
      ) : (
        <>
          {labelElement}
          {popover}
        </>
      )}
      <FieldMessages
        description={description}
        descriptionId={descriptionId}
        error={error}
        errorId={errorId}
      />
    </div>
  );
};

const TRIGGER_SIZE_CLASS = {
  md: `${fieldClass} ${fieldHeightClass} gap-2`,
  compact: `${compactFieldClass} gap-1.5`,
  sm: `${filterFieldBaseClass} ${focusRingClass} w-full gap-1`,
};

// cmdk の既定の照合は value（選択肢の id）にも一致してしまうので、表示名だけで探す
export const matchLabel = (_value: string, search: string, keywords?: string[]): number =>
  keywords?.some((keyword) => keyword.toLowerCase().includes(search.trim().toLowerCase())) ? 1 : 0;

/** 一覧の枠。長い候補に合わせてトリガーより広げ、画面の残りの幅を超える候補は折り返す */
export const comboboxContentClass = `${popoverPanelClass} z-50 w-max min-w-(--radix-popover-trigger-width) max-w-(--radix-popover-content-available-width)`;

const comboboxTriggerWidthContentClass = `${popoverPanelClass} z-50 w-(--radix-popover-trigger-width)`;

const comboboxInputBaseClass =
  "w-full border-b border-border bg-transparent px-3 text-text-primary placeholder:text-text-secondary focus:outline-hidden";
export const comboboxInputClass = `${comboboxInputBaseClass} py-2 text-sm`;
const comboboxCompactInputClass = `${comboboxInputBaseClass} py-1.5 text-xs`;

export const comboboxEmptyClass = "px-3 py-2 text-sm text-text-secondary";

/**
 * 一覧の項目。ハイライト中（cmdk の aria-selected）の項目は左端の選択の帯と背景で示す。
 * ポインターを重ねてもハイライトになるので、項目には data-no-hover-bar を付けてホバーの半分の濃さの帯を出さない
 */
export const itemClass =
  "selection-bar-start flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm text-text-primary wrap-anywhere aria-selected:selection-bar-on aria-selected:bg-surface-hover aria-disabled:opacity-50";
