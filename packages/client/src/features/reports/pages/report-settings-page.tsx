import { zodResolver } from "@hookform/resolvers/zod";
import {
  type DomainRevisionSnapshot,
  REPORT_LAYOUT_LABELS,
  type ReportConfigInput,
  type ReportConfigResponse,
  reportConfigInputSchema,
  reportLayoutValues,
  reportSectionsOrDefault,
} from "@riskarm/shared";
import type React from "react";
import { useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { useParams } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { AnimatedSlot } from "../../../shared/components/animated-slot";
import { Button } from "../../../shared/components/button";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { ErrorState } from "../../../shared/components/error-state";
import { TextField } from "../../../shared/components/field";
import { FormCancelLink } from "../../../shared/components/form-cancel-link";
import { FormFooter, FormSection } from "../../../shared/components/form-section";
import { useUploadingState } from "../../../shared/components/markdown-editor/use-uploading-state";
import { PageHeader } from "../../../shared/components/page-header";
import { useRevisionToRestore } from "../../../shared/components/revision-history/revision-restore";
import { useSaveResultStatus } from "../../../shared/components/save-status";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { errorBoxClass, radioClass } from "../../../shared/components/styles";
import { useVersionConflict } from "../../../shared/components/version-conflict";
import { domainBreadcrumbs, domainPaths } from "../../../shared/domain-outlet";
import { useLeaveConfirm } from "../../../shared/hooks/use-leave-confirm";
import { useRestoredValues } from "../../../shared/hooks/use-restored-values";
import { useDomainQuery } from "../../domains/use-domains";
import {
  type ReportConfigFormInput,
  ReportSectionListField,
} from "../components/report-section-list-field";
import { useReportConfigQuery, useUpdateReportConfigMutation } from "../use-reports";

const toFormValues = (
  config: Pick<ReportConfigResponse, "layout" | "author" | "sections">,
): ReportConfigFormInput => ({
  layout: config.layout,
  author: config.author ?? "",
  sections: config.sections,
});

/** ドメインの報告書のレイアウト・作成者・構成の設定 */
export const ReportSettingsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const domainId = Number.parseInt(id || "", 10);
  const domainQuery = useDomainQuery(domainId);
  const configQuery = useReportConfigQuery(domainId);
  const revision = useRevisionToRestore<DomainRevisionSnapshot>(
    `/api/domains/${domainId}`,
    domainPaths.history(domainId),
  );

  if (domainQuery.isLoading || configQuery.isLoading || revision.loading) {
    return <PageSkeleton />;
  }

  const domain = domainQuery.data;
  const config = configQuery.data;
  if (!domain || !config) {
    return (
      <ErrorState
        error={domainQuery.error ?? configQuery.error}
        notFoundMessage="ドメインが見つかりません。"
        back={{ to: "/domains", label: "ドメインに戻る" }}
      />
    );
  }
  if (revision.failure) return revision.failure;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="報告書の設定"
        breadcrumbs={domainBreadcrumbs(
          domain,
          null,
          { label: "報告書のプレビュー", to: domainPaths.report(domainId) },
          { label: "報告書の設定" },
        )}
        notice={revision.notice}
      />
      <ReportSettingsForm
        key={domainId}
        domainId={domainId}
        config={config}
        restored={revision.restored?.snapshot}
        onRestoredReplaced={revision.clear}
        onReload={async () => {
          const result = await configQuery.refetch();
          if (result.error) throw result.error;
          return result.data;
        }}
      />
    </div>
  );
};

const ReportSettingsForm: React.FC<{
  domainId: number;
  /** キャッシュの最新の設定。入力の途中でなければフォームに反映する */
  config: ReportConfigResponse;
  onReload: () => Promise<ReportConfigResponse | undefined>;
  /** 更新履歴のバージョンの内容。保存済みの設定を既定値に残したまま、入力を置き換える */
  restored?: DomainRevisionSnapshot;
  /** バージョンの内容を保存した、または最新の設定で置き換えた */
  onRestoredReplaced: () => void;
}> = ({ domainId, config, onReload, restored, onRestoredReplaced }) => {
  const updateMutation = useUpdateReportConfigMutation(domainId);
  const { onUploadingChange, saveBlockedReason } = useUploadingState();

  const form = useForm<ReportConfigFormInput, unknown, ReportConfigInput>({
    resolver: zodResolver(reportConfigInputSchema),
    defaultValues: toFormValues(config),
    mode: "onTouched",
  });
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = form;
  useRestoredValues(
    form,
    useMemo(
      () =>
        restored &&
        toFormValues({
          layout: restored.reportLayout,
          author: restored.reportAuthor,
          sections: reportSectionsOrDefault(restored.reportSections),
        }),
      [restored],
    ),
  );
  const saveResult = useSaveResultStatus(isDirty);
  useLeaveConfirm(isDirty);
  const versionConflict = useVersionConflict({
    current: config,
    reload: onReload,
    applyLatest: (latest) => {
      reset(toFormValues(latest));
      saveResult.clear();
      onRestoredReplaced();
    },
    subject: "報告書の設定",
    // 入力の途中に届いた新しい設定は反映しない。保存すると 409 になり、競合を知らせる
    adoptWhenClean: { dirty: isDirty },
  });
  const { baseVersion, adopt } = versionConflict;

  const onSubmit = (values: ReportConfigInput) => {
    versionConflict.clearNotice();
    updateMutation.mutate(
      { ...values, version: baseVersion ?? config.version },
      {
        // 空白の除去だけの保存でもフォームを保存した値に戻す
        onSuccess: (updated) => {
          adopt(updated);
          saveResult.markSaved();
          onRestoredReplaced();
        },
        onError: versionConflict.showConflict,
      },
    );
  };

  const sectionsError = errors.sections?.root?.message ?? errors.sections?.message;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-8">
      <AnimatedSlot parentGap={8} side="bottom">
        {versionConflict.notice}
      </AnimatedSlot>
      <DisabledFieldset disabled={updateMutation.isPending}>
        <FormSection title="レイアウト">
          <Controller
            control={control}
            name="layout"
            render={({ field }) => (
              <fieldset>
                <legend className="sr-only">レイアウト</legend>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  {reportLayoutValues.map((layout) => (
                    <label
                      key={layout}
                      className="inline-flex cursor-pointer items-center gap-2 text-sm text-text-primary"
                    >
                      <input
                        type="radio"
                        name={field.name}
                        value={layout}
                        checked={field.value === layout}
                        onChange={() => field.onChange(layout)}
                        onBlur={field.onBlur}
                        className={radioClass}
                      />
                      {REPORT_LAYOUT_LABELS[layout]}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          />
          <TextField
            id="reportAuthor"
            label="表紙の作成者"
            placeholder={config.defaultAuthor || undefined}
            error={errors.author?.message}
            {...register("author")}
          />
        </FormSection>

        <FormSection title="構成">
          {sectionsError && (
            <p role="alert" className={errorBoxClass}>
              {sectionsError}
            </p>
          )}
          <ReportSectionListField
            control={control}
            register={register}
            onUploadingChange={onUploadingChange}
          />
        </FormSection>
      </DisabledFieldset>

      <FormFooter status={saveResult.element}>
        <FormCancelLink
          to={domainPaths.report(domainId)}
          unsaved={isDirty}
          pending={updateMutation.isPending}
        />
        <Button
          type="submit"
          variant="primary"
          icon={ActionIcons.save}
          pending={updateMutation.isPending}
          disabledReason={saveBlockedReason}
        >
          {versionConflict.overwriting ? "上書き保存" : "設定を保存"}
        </Button>
      </FormFooter>
    </form>
  );
};
