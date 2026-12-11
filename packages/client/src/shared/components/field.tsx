import { ChevronDown, CircleQuestionMark, TriangleAlert } from "lucide-react";
import type React from "react";
import { useId } from "react";
import { type FieldHelp, HelpTooltip } from "./help-tooltip";
import {
  checkboxClass,
  compactFieldBaseClass,
  compactFieldClass,
  fieldClass,
  fieldErrorClass,
  fieldHeightClass,
  fieldWarningClass,
  filterFieldBaseClass,
  focusRingClass,
  insetFocusRingClass,
} from "./styles";
import { Tooltip } from "./tooltip";

interface FieldOwnProps {
  /** 省略したときは aria-label などで名前を付ける */
  label?: React.ReactNode;
  /** 必須の記号（*）と aria-required を付ける。検証は zod に任せるので、ブラウザの required は使わない */
  required?: boolean;
  /** 補足の説明。ラベルの横の「?」のツールチップで示し、入力欄の aria-describedby でも読み上げる */
  description?: React.ReactNode;
  error?: string;
  /** 保存は妨げない注意。error と違い aria-invalid を付けない */
  warning?: string;
  /** ラベルの横の ? から出す補足 */
  help?: FieldHelp;
  /** 外枠の class。省略すると幅いっぱいに広がる */
  className?: string;
  /** 入力欄そのものに追加する class */
  inputClassName?: string;
  /** 文中や表の中に置く小さな見た目 */
  compact?: boolean;
}

interface FieldA11y {
  id: string;
  "aria-required"?: true;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

/** ラベル・説明・エラーと入力欄を id で結ぶ。説明とエラーは読み上げ順に並べる */
export function useFieldA11y(
  {
    id,
    required,
    description,
    warning,
    error,
  }: Pick<FieldOwnProps, "required" | "description" | "warning" | "error"> & {
    id?: string;
  },
  externalDescribedBy?: string,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const descriptionId = description ? `${fieldId}-description` : undefined;
  const warningId = warning ? `${fieldId}-warning` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy =
    [externalDescribedBy, descriptionId, warningId, errorId].filter(Boolean).join(" ") || undefined;
  // 未指定の属性はキーごと省き、呼び出し側が渡した aria-* を undefined で上書きしない
  const a11y: FieldA11y = {
    id: fieldId,
    ...(required && { "aria-required": true }),
    ...(error && { "aria-invalid": true }),
    ...(describedBy && { "aria-describedby": describedBy }),
  };
  return { a11y, descriptionId, warningId, errorId };
}

export const FieldMessages: React.FC<{
  description?: React.ReactNode;
  descriptionId?: string;
  warning?: string;
  warningId?: string;
  error?: string;
  errorId?: string;
}> = ({ description, descriptionId, warning, warningId, error, errorId }) => (
  <>
    {/* 説明は FieldHint のツールチップで示す。読み上げ用に文を残す */}
    {description && (
      <span id={descriptionId} className="sr-only">
        {description}
      </span>
    )}
    {warning && (
      <p id={warningId} className={`mt-1 ${fieldWarningClass}`}>
        <TriangleAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {warning}
      </p>
    )}
    {error && (
      <p id={errorId} className={`mt-1 ${fieldErrorClass}`}>
        {error}
      </p>
    )}
  </>
);

const RequiredMark: React.FC = () => (
  <span className="ml-0.5 text-danger-text" aria-hidden="true">
    *
  </span>
);

/**
 * ラベルの横に置く「?」。hover・focus・押したときに説明を出す。
 * 読み上げの名前に欄のラベルを含め、同じ画面の「?」を区別できるようにする
 */
const FieldHint: React.FC<{ description: React.ReactNode; label: React.ReactNode }> = ({
  description,
  label,
}) => (
  <Tooltip content={description} openOnPress>
    <button
      type="button"
      aria-label={typeof label === "string" ? `${label}の説明` : "説明"}
      // アイコンは小さいまま、押せる範囲を 24px 四方にする
      className={`-my-1 ml-0.5 inline-flex size-6 cursor-help items-center justify-center rounded-sm align-middle text-text-secondary hover:text-text-primary ${focusRingClass}`}
    >
      <CircleQuestionMark className="size-3.5" aria-hidden="true" />
    </button>
  </Tooltip>
);

export const FieldLabel: React.FC<{
  htmlFor: string;
  /** label 要素の id。aria-labelledby でラベルに別の文字列を続けるときに渡す */
  labelId?: string;
  label: React.ReactNode;
  required?: boolean;
  description?: React.ReactNode;
  help?: FieldOwnProps["help"];
  /** 欄の左に横並びで置く */
  inline?: boolean;
}> = ({ htmlFor, labelId, label, required, description, help, inline = false }) => (
  // 必須の記号と ? は label の外に置き、ラベルの文字列を項目名だけに保つ
  <div className={`${inline ? "shrink-0" : "mb-2"} ${help ? "flex items-center gap-1" : ""}`}>
    <label id={labelId} htmlFor={htmlFor} className="text-sm font-medium text-text-primary">
      {label}
    </label>
    {required && <RequiredMark />}
    {description && <FieldHint description={description} label={label} />}
    {help && <HelpTooltip label={help.label}>{help.content}</HelpTooltip>}
  </div>
);

type NativeProps<T extends "input" | "textarea" | "select"> = Omit<
  React.ComponentProps<T>,
  "className" | "required"
>;

type ControlProps<T extends "input" | "textarea" | "select"> = NativeProps<T> & {
  className: string;
} & FieldA11y;

/** ラベル・入力欄・説明とエラーを縦に並べる。入力欄の要素は render で受け取る */
function useLabelledField<T extends "input" | "textarea" | "select">(
  props: NativeProps<T> & FieldOwnProps,
  render: (control: ControlProps<T>) => React.ReactNode,
  // 引数の既定値は undefined を渡しても使われるので、幅を付けないときは空文字を渡す。
  // singleLine は高さを決める 1 行の欄（input と select）。textarea は高さを固定しない
  { defaultClassName = "w-full", singleLine = false } = {},
) {
  const {
    label,
    required,
    description,
    warning,
    help,
    error,
    className,
    inputClassName = "",
    compact = false,
    id,
    "aria-describedby": externalDescribedBy,
    ...native
  } = props;
  const { a11y, descriptionId, warningId, errorId } = useFieldA11y(
    { id, required, description, warning, error },
    externalDescribedBy,
  );
  const labelElement = label && (
    <FieldLabel
      htmlFor={a11y.id}
      label={label}
      required={required}
      description={description}
      help={help}
      inline={compact}
    />
  );
  const control = render({
    ...a11y,
    ...(native as NativeProps<T>),
    className: `${compact ? compactFieldClass : `${fieldClass} ${singleLine ? fieldHeightClass : ""}`} ${inputClassName}`,
  });
  return (
    <div className={className ?? defaultClassName}>
      {/* 小さな欄はツールバーの1行に収まるよう、ラベルを左に置く */}
      {compact && labelElement ? (
        <div className="flex items-center gap-1.5">
          {labelElement}
          {control}
        </div>
      ) : (
        <>
          {labelElement}
          {control}
        </>
      )}
      <FieldMessages
        description={description}
        descriptionId={descriptionId}
        warning={warning}
        warningId={warningId}
        error={error}
        errorId={errorId}
      />
    </div>
  );
}

export type TextFieldProps = NativeProps<"input"> & FieldOwnProps;

/** 1行の入力欄。react-hook-form の register の戻り値をそのまま渡せる */
export const TextField: React.FC<TextFieldProps> = (props) =>
  useLabelledField<"input">(props, (control) => <input {...control} />, { singleLine: true });

export type TextAreaFieldProps = NativeProps<"textarea"> & FieldOwnProps;

export const TextAreaField: React.FC<TextAreaFieldProps> = (props) =>
  useLabelledField<"textarea">(props, (control) => <textarea {...control} />);

export type SelectFieldProps = NativeProps<"select"> & FieldOwnProps;

/** 選択肢は <option> を children で渡す */
export const SelectField: React.FC<SelectFieldProps> = (props) =>
  useLabelledField<"select">(
    props,
    ({ className, ...control }) =>
      props.compact ? (
        <CompactSelect {...control} className={props.inputClassName} />
      ) : (
        <div className="relative">
          <select {...control} className={`${className} peer appearance-none pr-9`} />
          <SelectChevron className="right-3" />
        </div>
      ),
    {
      // 文中に置く小さな選択欄は、周りの文に合わせて幅を取らない
      defaultClassName: props.compact ? "" : "w-full",
      singleLine: true,
    },
  );

/** 選択欄の右端に重ねる矢印。ブラウザ既定の矢印は形と色が環境で変わるので appearance-none で消して描く */
const SelectChevron: React.FC<{ className: string }> = ({ className }) => (
  <ChevronDown
    className={`pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 text-text-secondary peer-disabled:opacity-50 ${className}`}
    aria-hidden="true"
  />
);

export type CompactSelectProps = React.ComponentProps<"select"> & {
  /** 矢印を重ねる外枠の class。幅や位置はここに付ける */
  wrapperClassName?: string;
  /** フォーカスの枠を内側に描く。間隔を詰めて並べた表のセルに置くとき */
  insetFocusRing?: boolean;
  /** 表の見出しの下の検索欄の高さ（filterFieldBaseClass）にする */
  dense?: boolean;
};

/** 見出しの横や表のツールバー・セルに置く小さな選択欄 */
export const CompactSelect: React.FC<CompactSelectProps> = ({
  wrapperClassName = "w-fit",
  insetFocusRing = false,
  dense = false,
  className = "",
  ...props
}) => (
  <div className={`relative ${wrapperClassName}`}>
    <select
      {...props}
      className={`${dense ? filterFieldBaseClass : compactFieldBaseClass} ${insetFocusRing ? insetFocusRingClass : focusRingClass} peer appearance-none pr-7 ${className}`}
    />
    <SelectChevron className="right-2" />
  </div>
);

export type CheckboxFieldProps = Omit<NativeProps<"input">, "type"> &
  Omit<FieldOwnProps, "compact" | "warning" | "help">;

/** ラベルを右に置くチェックボックス */
export const CheckboxField: React.FC<CheckboxFieldProps> = ({
  label,
  required,
  description,
  error,
  className,
  inputClassName = "",
  id,
  "aria-describedby": externalDescribedBy,
  ...props
}) => {
  const { a11y, descriptionId, errorId } = useFieldA11y(
    { id, required, description, error },
    externalDescribedBy,
  );
  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          className={`${checkboxClass} ${inputClassName}`}
          {...a11y}
          {...props}
        />
        {label && (
          <label htmlFor={a11y.id} className="text-sm text-text-secondary cursor-pointer">
            {label}
          </label>
        )}
        {label && required && <RequiredMark />}
        {description && label && <FieldHint description={description} label={label} />}
      </div>
      <FieldMessages
        description={description}
        descriptionId={descriptionId}
        error={error}
        errorId={errorId}
      />
    </div>
  );
};
