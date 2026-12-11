import { ArrowDown, ArrowUp } from "lucide-react";
import type React from "react";
import { useId } from "react";
import {
  type Control,
  Controller,
  type FieldArray,
  type FieldArrayPath,
  type FieldPath,
  type FieldValues,
  useFieldArray,
} from "react-hook-form";
import { useRowActionFocus } from "../../hooks/use-row-action-focus";
import { renderStepMarkdown } from "../../utils/markdown";
import { ActionIcons } from "../action-icons";
import { Button, IconButton } from "../button";
import { MarkdownEditorLoader } from "./markdown-field";

interface StepListFieldProps<
  T extends FieldValues,
  N extends FieldArrayPath<T>,
  TOut extends FieldValues = T,
> {
  /** 手順の配列（各要素は本文を value に持つ）を持つフォームの control */
  control: Control<T, unknown, TOut>;
  onUploadingChange?: (uploading: boolean) => void;
  /** 手順の配列の名前 */
  name?: N;
  /** 読み上げる手順の名前（「再現手順 1」の「再現手順」） */
  stepLabel?: string;
  /** 手順の上に表示する短い名前と、直後に追加するボタンの名前に使う語 */
  shortLabel?: string;
  addLabel?: string;
  /** 追加する手順の値 */
  emptyStep?: FieldArray<T, N>;
  /** 手順ごとに、本文の上に置く欄 */
  renderStepFields?: (index: number) => React.ReactNode;
}

/** 手順の一覧。手順ごとに Markdown エディタを置き、番号付きのタイムラインで並べる。既定は再現手順 */
export function StepListField<
  T extends FieldValues,
  N extends FieldArrayPath<T> = FieldArrayPath<T>,
  TOut extends FieldValues = T,
>({
  control,
  onUploadingChange,
  name = "reproductionSteps" as N,
  stepLabel = "再現手順",
  shortLabel = "手順",
  addLabel = "再現手順を追加",
  emptyStep = { value: "" } as FieldArray<T, N>,
  renderStepFields,
}: StepListFieldProps<T, N, TOut>) {
  const { fields, append, insert, move, remove } = useFieldArray({ control, name });
  const baseId = useId();
  const { listRef, addButtonRef, focusAfterChange, rowButtonProps } = useRowActionFocus(fields);

  return (
    <div className="flex flex-col gap-3">
      <ol ref={listRef} className="flex flex-col gap-4">
        {fields.map((field, index) => {
          const labelId = `${baseId}-${field.id}`;
          const stepName = `${stepLabel} ${index + 1}`;
          return (
            <li key={field.id} className="flex gap-3">
              <div className="flex flex-col items-center" aria-hidden="true">
                <span className="flex h-6 min-w-6 shrink-0 items-center justify-center text-sm font-bold text-text-primary">
                  {index + 1}.
                </span>
                {index < fields.length - 1 && <span className="mt-1 w-px flex-1 bg-border" />}
              </div>
              <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span aria-hidden="true" className="text-xs font-medium text-text-secondary">
                    {shortLabel} {index + 1}
                  </span>
                  {/* 見た目は短く、読み上げでは「再現手順 n」とする（sr-only で繋ぐとブラウザが空白を挟む） */}
                  <span id={labelId} hidden>
                    {stepName}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <IconButton
                      icon={ArrowUp}
                      label={`${stepName} を上へ移動`}
                      disabled={index === 0}
                      onClick={() => {
                        focusAfterChange(field.id, "up");
                        move(index, index - 1);
                      }}
                      {...rowButtonProps(field.id, "up")}
                    />
                    <IconButton
                      icon={ArrowDown}
                      label={`${stepName} を下へ移動`}
                      disabled={index === fields.length - 1}
                      onClick={() => {
                        focusAfterChange(field.id, "down");
                        move(index, index + 1);
                      }}
                      {...rowButtonProps(field.id, "down")}
                    />
                    <IconButton
                      icon={ActionIcons.insert}
                      label={`${stepName} の直後に${shortLabel}を追加`}
                      onClick={() => insert(index + 1, emptyStep)}
                    />
                    <IconButton
                      icon={ActionIcons.delete}
                      label={`${stepName} を削除`}
                      disabled={fields.length === 1}
                      onClick={() => {
                        // 同じ位置に繰り上がる手順（末尾なら直前の手順）の削除ボタンへ
                        focusAfterChange((fields[index + 1] ?? fields[index - 1])?.id, "remove");
                        remove(index);
                      }}
                      className="hover:text-danger-text"
                      {...rowButtonProps(field.id, "remove")}
                    />
                  </div>
                </div>
                {renderStepFields?.(index)}
                <Controller
                  control={control}
                  name={`${name}.${index}.value` as FieldPath<T>}
                  render={({ field: step }) => (
                    <MarkdownEditorLoader
                      labelId={labelId}
                      value={step.value ?? ""}
                      onChange={step.onChange}
                      onBlur={step.onBlur}
                      ref={step.ref}
                      minRows={2}
                      render={renderStepMarkdown}
                      onUploadingChange={onUploadingChange}
                    />
                  )}
                />
              </div>
            </li>
          );
        })}
      </ol>
      <div ref={addButtonRef}>
        <Button
          className="mt-2"
          size="sm"
          icon={ActionIcons.create}
          onClick={() => append(emptyStep)}
        >
          {addLabel}
        </Button>
      </div>
    </div>
  );
}
