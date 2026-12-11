import { zodResolver } from "@hookform/resolvers/zod";
import type { TemplateRevisionSnapshot } from "@riskarm/shared";
import type React from "react";
import { useId, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { ComboboxField } from "../../../shared/components/combobox-field";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { TextField } from "../../../shared/components/field";
import {
  type FindingContentParams,
  formValuesToParams,
} from "../../../shared/components/finding-content/content-form";
import {
  ContentSection,
  EditorLayout,
  placeholderHelp,
  ReferencesSection,
  RiskEvaluationSection,
} from "../../../shared/components/finding-content/editor-layout";
import {
  BLANK_TEMPLATE_FIELDS,
  templateToFormValues,
} from "../../../shared/components/finding-content/template-fields";
import { FormCancelLink } from "../../../shared/components/form-cancel-link";
import { DraftRestoreBanner, DraftSavedStatus } from "../../../shared/components/form-draft-notice";
import { FormSection } from "../../../shared/components/form-section";
import { useUploadingState } from "../../../shared/components/markdown-editor/use-uploading-state";
import { type DraftSubmission, useFormDraft } from "../../../shared/hooks/use-form-draft";
import { usePerspectiveCategoryOptions } from "../../../shared/hooks/use-perspective-categories";
import { AttributeField } from "../../attributes/components/attribute-fields";
import type { Template } from "../api";
import { type TemplateFormData, type TemplateFormInput, templateFormSchema } from "../schema";

export interface TemplateFormProps {
  initialData?: Template;
  onSubmit: (
    data: FindingContentParams & { category: string; attributeIds: number[] },
    /** 下書きの後始末。保存に成功したら clear を呼ぶ（useSubmitForm が呼ぶ） */
    submission: DraftSubmission,
  ) => Promise<void>;
  /** 保存中。フォームを入力不可にし、送信ボタンを保存中の表示にする */
  isLoading?: boolean;
  submitLabel?: string;
  /** 「キャンセル」で戻る画面 */
  cancelTo: string;
  draftKey?: string;
  /** 更新履歴のバージョンの内容。保存済みの内容を既定値に残したまま、入力を置き換える */
  restored?: TemplateRevisionSnapshot;
  /** 提案中の下書きを復元して、バージョンの内容を置き換えたときに呼ぶ */
  onRestoredReplaced?: () => void;
}

const formValuesOf = (
  template: Pick<Template, keyof TemplateRevisionSnapshot> | undefined,
): TemplateFormInput => ({
  ...(template ? templateToFormValues(template) : BLANK_TEMPLATE_FIELDS),
  category: template?.category ?? "",
  attributeIds: template?.attributeIds ?? [],
});

export const TemplateForm: React.FC<TemplateFormProps> = ({
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = "保存",
  cancelTo,
  draftKey,
  restored,
  onRestoredReplaced,
}) => {
  const formId = useId();
  const { onUploadingChange, saveBlockedReason } = useUploadingState();
  const categoryOptions = usePerspectiveCategoryOptions();

  const form = useForm<TemplateFormInput, unknown, TemplateFormData>({
    resolver: zodResolver(templateFormSchema),
    mode: "onTouched",
    defaultValues: formValuesOf(initialData),
  });
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isDirty },
  } = form;
  const draft = useFormDraft({
    draftKey,
    form,
    restored: useMemo(() => restored && formValuesOf(restored), [restored]),
    onRestoredReplaced,
  });

  const handleFormSubmit = async (data: TemplateFormData) => {
    await onSubmit(
      { ...formValuesToParams(data), category: data.category, attributeIds: data.attributeIds },
      draft.beginSubmission(),
    );
  };

  return (
    <EditorLayout
      formId={formId}
      onSubmit={handleSubmit(handleFormSubmit)}
      asideLabel="分類と属性"
      aside={
        <DisabledFieldset disabled={isLoading} form={formId}>
          <Controller
            control={control}
            name="category"
            render={({ field, fieldState }) => (
              <ComboboxField
                label="分類"
                ref={field.ref}
                freeText
                clearable
                options={categoryOptions}
                value={field.value ?? ""}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />
          <AttributeField control={control} name="attributeIds" />
        </DisabledFieldset>
      }
      footer={
        <>
          <DraftSavedStatus savedAt={draft.savedAt} />
          <FormCancelLink to={cancelTo} unsaved={isDirty} draftKey={draftKey} pending={isLoading} />
          <Button
            type="submit"
            form={formId}
            variant="primary"
            icon={initialData ? ActionIcons.save : ActionIcons.create}
            pending={isLoading}
            disabledReason={saveBlockedReason}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <DisabledFieldset disabled={isLoading}>
        <DraftRestoreBanner
          pending={draft.pending}
          parentGap={8}
          onRestore={draft.restore}
          onDiscard={draft.discard}
        />

        <FormSection title="基本情報" variant="marked">
          <TextField
            label="タイトル"
            required
            help={placeholderHelp("タイトル")}
            {...register("title")}
            error={errors.title?.message}
            placeholder="例: SQLインジェクション"
          />
        </FormSection>

        <RiskEvaluationSection form={form} onUploadingChange={onUploadingChange} />
        <ContentSection form={form} onUploadingChange={onUploadingChange} />
        <ReferencesSection form={form} />
      </DisabledFieldset>
    </EditorLayout>
  );
};
