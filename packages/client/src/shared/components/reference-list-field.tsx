import { REFERENCES_MAX } from "@riskarm/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import type React from "react";
import { useId } from "react";
import {
  type Control,
  type FieldArray,
  type FieldArrayPath,
  type FieldPath,
  type FieldValues,
  get,
  useController,
  useFieldArray,
  useFormState,
} from "react-hook-form";
import { type RowAction, useRowActionFocus } from "../hooks/use-row-action-focus";
import { emptyReferenceRow } from "../utils/reference-rows";
import { ActionIcons } from "./action-icons";
import { Button, IconButton } from "./button";
import { TextField } from "./field";
import { fieldErrorClass } from "./styles";

/** 見出し行と入力行で同じ幅配分にする */
const COLUMN_CLASS = {
  title: "min-w-0 flex-2",
  url: "min-w-0 flex-2",
  publisher: "min-w-0 flex-1",
} as const;
const ACTIONS_CLASS = "flex w-20 shrink-0 items-center justify-end gap-0.5";
const COLUMN_LABELS = { title: "タイトル", url: "URL", publisher: "発行元" } as const;
type Column = keyof typeof COLUMN_CLASS;
const COLUMNS = Object.keys(COLUMN_CLASS) as Column[];

interface ReferenceListFieldProps<T extends FieldValues, TOut extends FieldValues = T> {
  /** `references: ReferenceRow[]` を持つフォームの control（検証は referenceRowsSchema） */
  control: Control<T, unknown, TOut>;
}

/** 参考文献の一覧。行ごとにタイトル・URL・発行元を入力し、追加・削除・並べ替えができる */
export function ReferenceListField<T extends FieldValues, TOut extends FieldValues = T>({
  control,
}: ReferenceListFieldProps<T, TOut>) {
  const name = "references" as FieldArrayPath<T>;
  const { fields, append, move, remove } = useFieldArray({ control, name });
  const { errors } = useFormState({ control, name: name as FieldPath<T> });
  const { listRef, addButtonRef, focusAfterChange, rowButtonProps } = useRowActionFocus(fields);
  const listErrorId = useId();
  // 件数の上限など一覧全体のエラー。行の欄のエラーは各欄の下に出る
  const listError: string | undefined =
    get(errors, `${name}.root.message`) ?? get(errors, `${name}.message`);

  return (
    <div>
      {fields.length > 0 && (
        // 各欄は aria-label で名前を持つので、見出しは見た目だけにする
        <div aria-hidden="true" className="mb-1 flex gap-2 text-xs font-medium text-text-secondary">
          {COLUMNS.map((column) => (
            <span key={column} className={COLUMN_CLASS[column]}>
              {COLUMN_LABELS[column]}
            </span>
          ))}
          <span className={ACTIONS_CLASS} />
        </div>
      )}
      <ol
        ref={listRef}
        aria-describedby={listError ? listErrorId : undefined}
        className="flex flex-col gap-2"
      >
        {fields.map((field, index) => {
          const rowName = `参考文献 ${index + 1}`;
          const actionButton = (action: RowAction) => rowButtonProps(field.id, action);
          return (
            <li key={field.id} className="flex items-start gap-2">
              <ReferenceRowInputs control={control} index={index} rowName={rowName} />
              <div className={`${ACTIONS_CLASS} py-1`}>
                <IconButton
                  icon={ArrowUp}
                  label={`${rowName} を上へ移動`}
                  disabled={index === 0}
                  onClick={() => {
                    focusAfterChange(field.id, "up");
                    move(index, index - 1);
                  }}
                  {...actionButton("up")}
                />
                <IconButton
                  icon={ArrowDown}
                  label={`${rowName} を下へ移動`}
                  disabled={index === fields.length - 1}
                  onClick={() => {
                    focusAfterChange(field.id, "down");
                    move(index, index + 1);
                  }}
                  {...actionButton("down")}
                />
                <IconButton
                  icon={ActionIcons.delete}
                  label={`${rowName} を削除`}
                  onClick={() => {
                    focusAfterChange((fields[index + 1] ?? fields[index - 1])?.id, "remove");
                    remove(index);
                  }}
                  className="hover:text-danger-text"
                  {...actionButton("remove")}
                />
              </div>
            </li>
          );
        })}
      </ol>
      {/* フォーカスを移せる欄が無いエラーなので、送信時に読み上げさせる */}
      {listError && (
        <p id={listErrorId} role="alert" className={`mt-1 ${fieldErrorClass}`}>
          {listError}
        </p>
      )}
      <div ref={addButtonRef}>
        <Button
          className="mt-2"
          size="sm"
          icon={ActionIcons.create}
          disabledReason={
            fields.length >= REFERENCES_MAX
              ? `参考文献は${REFERENCES_MAX}件まで登録できます`
              : undefined
          }
          onClick={() => append({ ...emptyReferenceRow } as FieldArray<T, FieldArrayPath<T>>)}
        >
          参考文献を追加
        </Button>
      </div>
    </div>
  );
}

function ReferenceRowInputs<T extends FieldValues, TOut extends FieldValues = T>({
  control,
  index,
  rowName,
}: {
  control: Control<T, unknown, TOut>;
  index: number;
  rowName: string;
}) {
  const path = (column: Column) => `references.${index}.${column}` as FieldPath<T>;
  const controllers = {
    title: useController({ control, name: path("title") }),
    url: useController({ control, name: path("url") }),
    publisher: useController({ control, name: path("publisher") }),
  };

  const inputFor = (column: Column, extra: React.ComponentProps<typeof TextField> = {}) => {
    const { field, fieldState } = controllers[column];
    return (
      <div key={column} className={COLUMN_CLASS[column]}>
        <TextField
          aria-label={`${rowName} ${COLUMN_LABELS[column]}`}
          ref={field.ref}
          name={field.name}
          value={(field.value as string | undefined) ?? ""}
          onChange={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
          {...extra}
        />
      </div>
    );
  };

  return (
    <>
      {inputFor("title")}
      {inputFor("url", { inputMode: "url", placeholder: "https://" })}
      {inputFor("publisher")}
    </>
  );
}
