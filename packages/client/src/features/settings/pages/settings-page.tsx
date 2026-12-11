import { zodResolver } from "@hookform/resolvers/zod";
import { DEFAULT_REPORT_HEADER } from "@riskarm/shared";
import type React from "react";
import { useLayoutEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { ErrorState } from "../../../shared/components/error-state";
import { TextField } from "../../../shared/components/field";
import { FormFooter, FormSection } from "../../../shared/components/form-section";
import { useUploadingState } from "../../../shared/components/markdown-editor/use-uploading-state";
import { PageHeader } from "../../../shared/components/page-header";
import { useSaveResultStatus } from "../../../shared/components/save-status";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { useLeaveConfirm } from "../../../shared/hooks/use-leave-confirm";
import type { Setting } from "../api";
import { NotificationChannels } from "../components/notification-channels";
import { ReportHeaderField } from "../components/report-header-field";
import { type SettingsFormData, settingsFormSchema } from "../schema";
import { useSettingsQuery, useUpdateSettingsMutation } from "../use-settings";

const toFormValues = ({ id: _id, ...values }: Setting): SettingsFormData => values;

export const SettingsPage: React.FC = () => {
  const { data: settings, isLoading, error, refetch } = useSettingsQuery();
  const updateMutation = useUpdateSettingsMutation();
  const { isUploading, onUploadingChange, saveBlockedReason } = useUploadingState();
  const {
    control,
    register,
    setValue,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<SettingsFormData>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: {
      reportTitle: "",
      notFoundPrefix: "",
      reportAuthor: "",
      sessionTtlDays: 7,
      ...DEFAULT_REPORT_HEADER,
    },
  });
  const saveResult = useSaveResultStatus(isDirty);
  useLeaveConfirm(isDirty);

  // ロゴの URL は取得のたびに署名が変わるので、再取得のたびに新しいデータが届く。
  // 編集中のフォームは上書きしない（保存した値は保存の応答で戻す）
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  // 描画の前に値を入れ、取得した直後に既定値のフォームを表示しない
  useLayoutEffect(() => {
    if (settings && !isDirtyRef.current) reset(toFormValues(settings));
  }, [settings, reset]);

  if (isLoading) {
    return <PageSkeleton breadcrumbs={false} />;
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="システム設定" />

      <div className="flex flex-col gap-8">
        {error && (
          <ErrorState title="設定の取得に失敗しました" error={error} onRetry={() => refetch()} />
        )}

        {/* 既定値のフォームを保存して設定を上書きしないよう、取得できるまでフォームを出さない */}
        {settings && (
          // DisabledFieldset は display: contents なので、節と保存の行を form の gap で並べる
          <form
            onSubmit={handleSubmit((data) =>
              updateMutation.mutate(data, {
                onSuccess: (updated) => {
                  reset(toFormValues(updated));
                  saveResult.markSaved();
                },
              }),
            )}
            className="flex flex-col gap-8"
            noValidate
          >
            <DisabledFieldset disabled={updateMutation.isPending}>
              <FormSection title="報告書">
                <TextField
                  id="reportTitle"
                  label="報告書のタイトル"
                  required
                  {...register("reportTitle")}
                  error={errors.reportTitle?.message}
                  placeholder="例: 脆弱性診断結果_{{domain.name}}"
                  description="使える変数: {{domain.id}} {{domain.name}} {{domain.description}} {{domain.url}} {{domain.startDate}} {{domain.endDate}}"
                />

                <TextField
                  id="notFoundPrefix"
                  label="未検出の脆弱性のタイトルの先頭につける文字"
                  required
                  {...register("notFoundPrefix")}
                  error={errors.notFoundPrefix?.message}
                  placeholder="例: [未検出]"
                />

                <TextField
                  id="reportAuthor"
                  label="表紙の作成者"
                  {...register("reportAuthor")}
                  error={errors.reportAuthor?.message}
                  placeholder="例: 株式会社サンプル セキュリティ診断部"
                />
              </FormSection>

              <FormSection title="報告書のヘッダー">
                <ReportHeaderField
                  control={control}
                  setValue={setValue}
                  isUploading={isUploading}
                  onUploadingChange={onUploadingChange}
                />
              </FormSection>

              <FormSection title="ログイン">
                <TextField
                  id="sessionTtlDays"
                  label="ログインの有効期間（日）"
                  required
                  type="number"
                  step={1}
                  min={1}
                  max={90}
                  className="w-1/3"
                  help={{
                    label: "ログインの有効期間の適用",
                    content:
                      "次のログインから新しい日数を適用します。ログイン中のユーザーの期限は変わりません。",
                  }}
                  {...register("sessionTtlDays", { valueAsNumber: true })}
                  error={errors.sessionTtlDays?.message}
                />
              </FormSection>
            </DisabledFieldset>

            <FormFooter sticky={false} status={saveResult.element}>
              <Button
                type="submit"
                variant="primary"
                icon={ActionIcons.save}
                pending={updateMutation.isPending}
                disabledReason={saveBlockedReason}
              >
                設定を保存
              </Button>
            </FormFooter>
          </form>
        )}

        <FormSection title="通知チャネル">
          <NotificationChannels />
        </FormSection>
      </div>
    </div>
  );
};
