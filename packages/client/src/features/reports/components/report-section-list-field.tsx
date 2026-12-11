import {
  REPORT_CONFIG_LIMITS,
  REPORT_SECTION_LABELS,
  type ReportSection,
  type reportConfigInputSchema,
  type StoredReportSection,
} from "@riskarm/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  type Control,
  type UseFormRegister,
  useFieldArray,
  useFormState,
  useWatch,
} from "react-hook-form";
import type { z } from "zod";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, IconButton } from "../../../shared/components/button";
import { CheckboxField, TextField } from "../../../shared/components/field";
import { MarkdownField } from "../../../shared/components/markdown-editor/markdown-field";
import { useRowActionFocus } from "../../../shared/hooks/use-row-action-focus";

export type ReportConfigFormInput = z.input<typeof reportConfigInputSchema>;

const NEW_TEXT_SECTION: ReportSection = {
  kind: "text",
  title: "",
  body: "",
  pageBreakBefore: true,
};

/** 行の名前。文章は題名を添えて、同じ種類の行を読み上げで区別できるようにする */
function sectionName(section: StoredReportSection | undefined): string {
  if (!section) return "";
  if (section.kind !== "text") return REPORT_SECTION_LABELS[section.kind];
  return `${REPORT_SECTION_LABELS.text} ${section.title.trim() || "（題名なし）"}`;
}

/**
 * 報告書の構成。行を上下に移動して順序を決める。組み込みのセクションは削除できず、付録と遷移フローは含めるかを選べる。
 * 文章は題名・本文（Markdown）・前で改ページするかを入力する
 */
export function ReportSectionListField({
  control,
  register,
  onUploadingChange,
}: {
  control: Control<ReportConfigFormInput>;
  register: UseFormRegister<ReportConfigFormInput>;
  onUploadingChange: (uploading: boolean) => void;
}) {
  const { fields, append, move, remove } = useFieldArray({ control, name: "sections" });
  const sections = useWatch({ control, name: "sections" });
  const { listRef, addButtonRef, focusAfterChange, rowButtonProps } = useRowActionFocus(fields);
  const textCount = sections.filter((section) => section.kind === "text").length;

  return (
    <div className="flex flex-col gap-3">
      <ol ref={listRef} aria-label="構成" className="flex flex-col">
        {fields.map((field, index) => {
          const section = sections[index];
          const name = sectionName(section);
          return (
            <li
              key={field.id}
              data-section-kind={field.kind}
              className="flex flex-col gap-4 border-t border-border py-3 first:border-t-0 first:pt-0"
            >
              <div className="flex min-h-8 items-center gap-4">
                <span className="text-sm font-medium text-text-primary">
                  {REPORT_SECTION_LABELS[field.kind]}
                </span>
                {field.kind === "appendix" && (
                  <>
                    <CheckboxField
                      label="付録を含める"
                      {...register(`sections.${index}.enabled`)}
                    />
                    <CheckboxField
                      label="遷移フローを含める"
                      {...register(`sections.${index}.flows`)}
                    />
                  </>
                )}
                <div className="ml-auto flex items-center gap-0.5">
                  <IconButton
                    icon={ArrowUp}
                    label={`${name} を上へ移動`}
                    disabled={index === 0}
                    onClick={() => {
                      focusAfterChange(field.id, "up");
                      move(index, index - 1);
                    }}
                    {...rowButtonProps(field.id, "up")}
                  />
                  <IconButton
                    icon={ArrowDown}
                    label={`${name} を下へ移動`}
                    disabled={index === fields.length - 1}
                    onClick={() => {
                      focusAfterChange(field.id, "down");
                      move(index, index + 1);
                    }}
                    {...rowButtonProps(field.id, "down")}
                  />
                  {field.kind === "text" && (
                    <IconButton
                      icon={ActionIcons.delete}
                      label={`${name} を削除`}
                      onClick={() => {
                        // 同じ位置に繰り上がる行（末尾なら直前の行）の削除ボタンへ。組み込みの行なら上下の移動へ
                        focusAfterChange((fields[index + 1] ?? fields[index - 1])?.id, "remove");
                        remove(index);
                      }}
                      className="hover:text-danger-text"
                      {...rowButtonProps(field.id, "remove")}
                    />
                  )}
                </div>
              </div>
              {field.kind === "text" && (
                <TextSectionFields
                  index={index}
                  control={control}
                  register={register}
                  onUploadingChange={onUploadingChange}
                />
              )}
            </li>
          );
        })}
      </ol>
      <div ref={addButtonRef}>
        <Button
          size="sm"
          icon={ActionIcons.create}
          onClick={() => append(NEW_TEXT_SECTION)}
          disabledReason={
            textCount >= REPORT_CONFIG_LIMITS.textSections
              ? `文章は${REPORT_CONFIG_LIMITS.textSections}件まで追加できます`
              : undefined
          }
        >
          文章を追加
        </Button>
      </div>
    </div>
  );
}

function TextSectionFields({
  index,
  control,
  register,
  onUploadingChange,
}: {
  index: number;
  control: Control<ReportConfigFormInput>;
  register: UseFormRegister<ReportConfigFormInput>;
  onUploadingChange: (uploading: boolean) => void;
}) {
  const { errors } = useFormState({ control, name: `sections.${index}` });
  const error = errors.sections?.[index] as
    | { title?: { message?: string }; body?: { message?: string } }
    | undefined;
  return (
    <div className="flex flex-col gap-4">
      <TextField
        label="題名"
        required
        error={error?.title?.message}
        {...register(`sections.${index}.title`)}
      />
      <MarkdownField
        control={control}
        name={`sections.${index}.body`}
        label="本文"
        minRows={4}
        onUploadingChange={onUploadingChange}
        error={error?.body?.message}
      />
      <CheckboxField label="前で改ページする" {...register(`sections.${index}.pageBreakBefore`)} />
    </div>
  );
}
