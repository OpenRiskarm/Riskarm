import { zodResolver } from "@hookform/resolvers/zod";
import {
  httpMethodValues,
  PERSPECTIVE_TARGET_LABELS,
  PerspectiveTarget,
  perspectiveTargetValues,
  templateOptionLabel,
} from "@riskarm/shared";
import type React from "react";
import { useId, useMemo } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { ComboboxField } from "../../../shared/components/combobox-field";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { CheckboxField, TextField } from "../../../shared/components/field";
import { EditorLayout } from "../../../shared/components/finding-content/editor-layout";
import { FormCancelLink } from "../../../shared/components/form-cancel-link";
import { DraftRestoreBanner, DraftSavedStatus } from "../../../shared/components/form-draft-notice";
import { FormSection } from "../../../shared/components/form-section";
import { MarkdownField } from "../../../shared/components/markdown-editor/markdown-field";
import { useUploadingState } from "../../../shared/components/markdown-editor/use-uploading-state";
import { ReferenceListField } from "../../../shared/components/reference-list-field";
import { labelClass, radioClass } from "../../../shared/components/styles";
import { type DraftSubmission, useFormDraft } from "../../../shared/hooks/use-form-draft";
import { usePerspectiveCategoryOptions } from "../../../shared/hooks/use-perspective-categories";
import { fromReferenceRows, toReferenceRows } from "../../../shared/utils/reference-rows";
import { AttributeField } from "../../attributes/components/attribute-fields";
import { useTemplateOptionsQuery } from "../../templates/use-templates";
import type { Perspective, PerspectiveParams } from "../api";
import { type PerspectiveFormData, perspectiveFormSchema } from "../schema";

export interface PerspectiveFormProps {
  initialData?: Perspective;
  /** submission は下書きの後始末。保存に成功したら clear を呼ぶ（useSubmitForm が呼ぶ） */
  onSubmit: (data: PerspectiveParams, submission: DraftSubmission) => Promise<void>;
  /** 保存中。フォームを入力不可にし、送信ボタンを保存中の表示にする */
  isLoading?: boolean;
  submitLabel?: string;
  /** 「キャンセル」で戻る画面 */
  cancelTo: string;
  draftKey?: string;
}

export const PerspectiveForm: React.FC<PerspectiveFormProps> = ({
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = "保存",
  cancelTo,
  draftKey,
}) => {
  const formId = useId();
  const { onUploadingChange, saveBlockedReason } = useUploadingState();
  const categoryOptions = usePerspectiveCategoryOptions();
  const { data: templates } = useTemplateOptionsQuery();
  const templateOptions = useMemo(
    () => (templates ?? []).map((t) => ({ value: String(t.id), label: templateOptionLabel(t) })),
    [templates],
  );

  // 一覧に無い拡張メソッド（PROPFIND など）が保存されていれば、選択肢に加えて残す
  const methods = useMemo(
    () => [...new Set([...httpMethodValues, ...(initialData?.appliesToMethods ?? [])])],
    [initialData],
  );

  const form = useForm<PerspectiveFormData>({
    resolver: zodResolver(perspectiveFormSchema),
    mode: "onTouched",
    defaultValues: {
      title: initialData?.title ?? "",
      category: initialData?.category ?? "",
      description: initialData?.description ?? "",
      procedure: initialData?.procedure ?? "",
      remediation: initialData?.remediation ?? "",
      references: toReferenceRows(initialData?.references ?? []),
      target: initialData?.target ?? PerspectiveTarget.ENDPOINT,
      appliesToMethods: initialData?.appliesToMethods ?? [],
      attributeIds: initialData?.attributeIds ?? [],
      defaultTemplateId: initialData?.defaultTemplateId
        ? String(initialData.defaultTemplateId)
        : "",
      sortOrder: initialData?.sortOrder ?? 0,
    },
  });
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isDirty },
  } = form;
  const draft = useFormDraft({ draftKey, form });
  // 対象メソッドはエンドポイントを対象にするときだけ使う
  const forEndpoint = useWatch({ control, name: "target" }) === PerspectiveTarget.ENDPOINT;

  const handleFormSubmit = (data: PerspectiveFormData) =>
    onSubmit(
      {
        title: data.title,
        category: data.category,
        description: data.description,
        procedure: data.procedure,
        remediation: data.remediation,
        references: fromReferenceRows(data.references),
        target: data.target,
        // 選択肢の並び（意味順）で送る
        appliesToMethods:
          data.target === PerspectiveTarget.ENDPOINT
            ? methods.filter((method) => data.appliesToMethods.includes(method))
            : [],
        attributeIds: data.attributeIds,
        defaultTemplateId: data.defaultTemplateId ? Number(data.defaultTemplateId) : null,
        sortOrder: data.sortOrder,
      },
      draft.beginSubmission(),
    );

  // 分類から既定のテンプレートまでは右の列に置き、フォームの外にあるので Enter で送信しない
  return (
    <EditorLayout
      formId={formId}
      onSubmit={handleSubmit(handleFormSubmit)}
      variant="plain"
      asideLabel="診断観点の情報"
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
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />
          <TextField
            label="表示順"
            type="number"
            step={1}
            min={-1_000_000}
            max={1_000_000}
            {...register("sortOrder", { valueAsNumber: true })}
            error={errors.sortOrder?.message}
          />

          {/* スコープと同じく対象は作成後に変えられないので、編集では欄を出さない */}
          {!initialData && (
            <fieldset>
              <legend className={labelClass}>対象</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {perspectiveTargetValues.map((target) => (
                  <label
                    key={target}
                    className="inline-flex cursor-pointer items-center gap-2 text-sm text-text-primary"
                  >
                    <input
                      type="radio"
                      value={target}
                      {...register("target")}
                      className={radioClass}
                    />
                    {PERSPECTIVE_TARGET_LABELS[target]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {forEndpoint && (
            <fieldset>
              <legend className={labelClass}>対象メソッド</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {methods.map((method) => (
                  <CheckboxField
                    key={method}
                    label={method}
                    value={method}
                    {...register("appliesToMethods")}
                  />
                ))}
              </div>
            </fieldset>
          )}

          <AttributeField control={control} name="attributeIds" />

          <Controller
            control={control}
            name="defaultTemplateId"
            render={({ field, fieldState }) => (
              <ComboboxField
                label="既定のテンプレート"
                ref={field.ref}
                clearable
                options={templateOptions}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />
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

        <FormSection title="基本情報">
          <TextField
            label="タイトル"
            required
            {...register("title")}
            error={errors.title?.message}
          />
        </FormSection>

        <FormSection title="内容">
          <MarkdownField
            control={control}
            name="description"
            label="診断観点"
            error={errors.description?.message}
            minRows={4}
            onUploadingChange={onUploadingChange}
          />
          <MarkdownField
            control={control}
            name="procedure"
            label="確認方法"
            error={errors.procedure?.message}
            minRows={6}
            onUploadingChange={onUploadingChange}
          />
          <MarkdownField
            control={control}
            name="remediation"
            label="対策方法"
            error={errors.remediation?.message}
            minRows={4}
            onUploadingChange={onUploadingChange}
          />
        </FormSection>

        <FormSection title="参考文献">
          <div className="min-w-0">
            <ReferenceListField control={control} />
          </div>
        </FormSection>
      </DisabledFieldset>
    </EditorLayout>
  );
};
