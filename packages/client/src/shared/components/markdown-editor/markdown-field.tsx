import type React from "react";
import { lazy, Suspense, useId } from "react";
import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";
import { FieldMessages } from "../field";
import { type FieldHelp, HelpTooltip } from "../help-tooltip";
import { labelTextClass } from "../styles";
import type { MarkdownEditorProps } from "./markdown-editor";

// CodeMirror は重いので、フォームを開いたときに初めて読み込む
const LazyMarkdownEditor = lazy(() =>
  import("./markdown-editor").then((module) => ({ default: module.MarkdownEditor })),
);

export const MarkdownEditorLoader: React.FC<MarkdownEditorProps> = (props) => (
  <Suspense
    fallback={
      <div
        aria-busy="true"
        className="motion-safe:animate-pulse rounded-sm border border-border-input bg-surface-raised/80"
        style={{ height: `${(props.minRows ?? 4) * 1.5 + 4.5}rem` }}
      />
    }
  >
    <LazyMarkdownEditor {...props} />
  </Suspense>
);

interface MarkdownFieldProps<T extends FieldValues, TOut extends FieldValues = T> {
  control: Control<T, unknown, TOut>;
  name: FieldPath<T>;
  /** 表示するラベル。既存の見出しを名前にするときは代わりに `labelledBy` を渡す */
  label?: React.ReactNode;
  labelledBy?: string;
  /** ラベルの横の ? から出す補足（label を渡したときだけ） */
  help?: FieldHelp;
  placeholder?: string;
  minRows?: number;
  onUploadingChange?: (uploading: boolean) => void;
  /** 入力の誤り。エディタの下に出し、エディタに関連付ける */
  error?: string;
}

/** react-hook-form のフィールドとしての Markdown エディタ（ラベル付き） */
export function MarkdownField<T extends FieldValues, TOut extends FieldValues = T>({
  control,
  name,
  label,
  labelledBy,
  help,
  error,
  ...editorProps
}: MarkdownFieldProps<T, TOut>) {
  const { field } = useController({ control, name });
  const generatedId = useId();
  const errorId = `${generatedId}-error`;
  const labelId = labelledBy ?? generatedId;
  return (
    <div>
      {!labelledBy && (
        <div className="mb-2 flex items-center gap-1">
          <span id={labelId} className={labelTextClass}>
            {label}
          </span>
          {help && <HelpTooltip label={help.label}>{help.content}</HelpTooltip>}
        </div>
      )}
      <MarkdownEditorLoader
        labelId={labelId}
        value={field.value ?? ""}
        onChange={field.onChange}
        onBlur={field.onBlur}
        ref={field.ref}
        errorId={error ? errorId : undefined}
        {...editorProps}
      />
      <FieldMessages error={error} errorId={errorId} />
    </div>
  );
}
