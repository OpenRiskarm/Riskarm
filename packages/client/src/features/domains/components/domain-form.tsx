import { zodResolver } from "@hookform/resolvers/zod";
import { type DomainRevisionSnapshot, PERIOD_ORDER_ERROR } from "@riskarm/shared";
import type React from "react";
import { useId, useMemo } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, IconButton } from "../../../shared/components/button";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { TextAreaField, TextField } from "../../../shared/components/field";
import { FormCancelLink } from "../../../shared/components/form-cancel-link";
import { DraftRestoreBanner, DraftSavedStatus } from "../../../shared/components/form-draft-notice";
import { FormFooter } from "../../../shared/components/form-section";
import { fieldErrorClass, labelClass } from "../../../shared/components/styles";
import { type DraftSubmission, useFormDraft } from "../../../shared/hooks/use-form-draft";
import { useRowActionFocus } from "../../../shared/hooks/use-row-action-focus";
import { AttributeField } from "../../attributes/components/attribute-fields";
import type { CreateDomainParams, Domain } from "../api";
import { type DomainFormData, type DomainFormInput, domainFormSchema } from "../schema";

export interface DomainFormProps {
  initialData?: Domain;
  /** submission は下書きの後始末。保存に成功したら clear を呼ぶ（useSubmitForm が呼ぶ） */
  onSubmit: (data: CreateDomainParams, submission: DraftSubmission) => Promise<void>;
  /** 保存中。フォームを入力不可にし、送信ボタンを保存中の表示にする */
  isLoading?: boolean;
  submitLabel?: string;
  /** 「キャンセル」で戻る画面 */
  cancelTo: string;
  draftKey?: string;
  /** 更新履歴のバージョンの内容。保存済みの内容を既定値に残したまま、入力を置き換える */
  restored?: DomainRevisionSnapshot;
  /** 提案中の下書きを復元して、バージョンの内容を置き換えたときに呼ぶ */
  onRestoredReplaced?: () => void;
}

type DomainFormSource = Pick<
  Domain,
  "name" | "description" | "url" | "startDate" | "endDate" | "surveyItems" | "attributeIds"
>;

const formValuesOf = (domain: DomainFormSource | undefined): DomainFormInput => ({
  name: domain?.name || "",
  description: domain?.description || "",
  url: domain?.url || "",
  startDate: domain?.startDate ? domain.startDate.slice(0, 10) : "",
  endDate: domain?.endDate ? domain.endDate.slice(0, 10) : "",
  surveyItems:
    domain?.surveyItems && domain.surveyItems.length > 0
      ? domain.surveyItems.map((val) => ({ value: val }))
      : [{ value: "" }],
  attributeIds: domain?.attributeIds ?? [],
});

export const DomainForm: React.FC<DomainFormProps> = ({
  initialData,
  onSubmit,
  isLoading = false,
  submitLabel = "保存",
  cancelTo,
  draftKey,
  restored,
  onRestoredReplaced,
}) => {
  const form = useForm<DomainFormInput, unknown, DomainFormData>({
    resolver: zodResolver(domainFormSchema),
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

  const { fields, append, remove } = useFieldArray({
    control,
    name: "surveyItems",
  });
  const { listRef, addButtonRef, focusAfterChange, rowButtonProps } = useRowActionFocus(fields);

  const handleFormSubmit = (data: DomainFormData) =>
    onSubmit(
      {
        name: data.name,
        description: data.description || "",
        url: data.url || "",
        // <input type="date"> の値 (YYYY-MM-DD) はサーバの保存形式と同じなので変換しない
        startDate: data.startDate || undefined,
        endDate: data.endDate || undefined,
        surveyItems: data.surveyItems
          .map((item) => item.value.trim())
          .filter((item) => item.length > 0),
        attributeIds: data.attributeIds,
      },
      draft.beginSubmission(),
    );

  // 件数の上限など一覧全体のエラー。行の欄のエラーは各欄の下に出る
  const surveyItemsError = errors.surveyItems?.root?.message ?? errors.surveyItems?.message;
  const surveyItemsErrorId = useId();
  // 期間の順序の誤りは 2 つの欄にまたがるので、日付の行の下に 1 行で出し、両方の欄から参照する
  const periodError =
    errors.endDate?.message === PERIOD_ORDER_ERROR ? PERIOD_ORDER_ERROR : undefined;
  const periodErrorId = useId();
  const periodErrorProps = periodError
    ? { "aria-invalid": true as const, "aria-describedby": periodErrorId }
    : {};

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="flex flex-col gap-4" noValidate>
      <DisabledFieldset disabled={isLoading}>
        <DraftRestoreBanner
          pending={draft.pending}
          parentGap={4}
          onRestore={draft.restore}
          onDiscard={draft.discard}
        />

        <TextField
          label="ドメイン名"
          required
          placeholder="例: 社内ポータルサイト"
          error={errors.name?.message}
          {...register("name")}
        />

        <TextAreaField
          label="説明"
          rows={4}
          error={errors.description?.message}
          {...register("description")}
        />

        <TextField
          label="URL"
          inputMode="url"
          placeholder="https://example.com"
          error={errors.url?.message}
          {...register("url")}
        />

        <fieldset>
          <legend className={labelClass}>診断期間</legend>
          <div className="flex items-start gap-2">
            <TextField
              className="w-48"
              aria-label="開始日"
              type="date"
              error={errors.startDate?.message}
              {...periodErrorProps}
              // 順序の誤りは終了日に付くので、開始日を変えたときも検証し直す
              {...register("startDate", { deps: "endDate" })}
            />
            {/* 入力欄の高さの中央に置く */}
            <span aria-hidden="true" className="leading-9">
              〜
            </span>
            <TextField
              className="w-48"
              aria-label="終了日"
              type="date"
              error={periodError ? undefined : errors.endDate?.message}
              {...periodErrorProps}
              {...register("endDate")}
            />
          </div>
          {periodError && (
            <p id={periodErrorId} className={`mt-1 ${fieldErrorClass}`}>
              {periodError}
            </p>
          )}
        </fieldset>

        <AttributeField control={control} name="attributeIds" />

        <fieldset>
          <legend className={labelClass}>診断実施項目</legend>
          <ol
            ref={listRef}
            aria-describedby={surveyItemsError ? surveyItemsErrorId : undefined}
            className="flex flex-col gap-2"
          >
            {fields.map((field, index) => {
              const rowName = `診断実施項目 ${index + 1}`;
              return (
                <li key={field.id} className="flex items-start gap-2">
                  <TextField
                    className="flex-1"
                    aria-label={rowName}
                    error={errors.surveyItems?.[index]?.value?.message}
                    {...register(`surveyItems.${index}.value`)}
                  />
                  <IconButton
                    icon={ActionIcons.delete}
                    label={`${rowName} を削除`}
                    className="mt-1.5 hover:text-danger-text"
                    onClick={() => {
                      focusAfterChange((fields[index + 1] ?? fields[index - 1])?.id, "remove");
                      remove(index);
                    }}
                    {...rowButtonProps(field.id, "remove")}
                  />
                </li>
              );
            })}
          </ol>
          {/* フォーカスを移せる欄が無いエラーなので、送信時に読み上げさせる */}
          {surveyItemsError && (
            <p id={surveyItemsErrorId} role="alert" className={`mt-1 ${fieldErrorClass}`}>
              {surveyItemsError}
            </p>
          )}
          <div ref={addButtonRef}>
            <Button
              className="mt-2"
              variant="secondary"
              size="sm"
              outline
              icon={ActionIcons.create}
              onClick={() => append({ value: "" })}
            >
              項目を追加
            </Button>
          </div>
        </fieldset>
      </DisabledFieldset>

      <FormFooter>
        <DraftSavedStatus savedAt={draft.savedAt} />
        <FormCancelLink to={cancelTo} unsaved={isDirty} draftKey={draftKey} pending={isLoading} />
        <Button
          type="submit"
          variant="primary"
          icon={initialData ? ActionIcons.save : ActionIcons.create}
          pending={isLoading}
        >
          {submitLabel}
        </Button>
      </FormFooter>
    </form>
  );
};
