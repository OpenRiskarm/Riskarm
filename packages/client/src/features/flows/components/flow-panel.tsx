import { zodResolver } from "@hookform/resolvers/zod";
import { endpointLabel, type FlowResponse, type FlowStep } from "@riskarm/shared";
import type React from "react";
import { useId, useMemo, useState } from "react";
import { type Control, Controller, useForm, useWatch } from "react-hook-form";
import { ActionIcons } from "../../../shared/components/action-icons";
import { DeletedBadge } from "../../../shared/components/badge";
import { Button } from "../../../shared/components/button";
import { ComboboxField } from "../../../shared/components/combobox-field";
import {
  DetailSection,
  emptyValue,
  MarkdownOrEmpty,
} from "../../../shared/components/detail-section";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { ErrorState } from "../../../shared/components/error-state";
import { TextField } from "../../../shared/components/field";
import { MarkdownField } from "../../../shared/components/markdown-editor/markdown-field";
import { StepListField } from "../../../shared/components/markdown-editor/step-list-field";
import { useUploadingState } from "../../../shared/components/markdown-editor/use-uploading-state";
import { MarkdownViewer } from "../../../shared/components/markdown-viewer";
import { OptionsLoadErrors } from "../../../shared/components/options-load-errors";
import { useSaveResultStatus } from "../../../shared/components/save-status";
import {
  PanelFooter,
  type PanelSiblings,
  SidePanel,
  usePanelAutoFocus,
  useReportUnsavedChanges,
} from "../../../shared/components/side-panel";
import { Skeleton } from "../../../shared/components/skeleton";
import { StepList } from "../../../shared/components/step-list";
import { labelTextClass, metaListClass, metaTermClass } from "../../../shared/components/styles";
import { useVersionConflict } from "../../../shared/components/version-conflict";
import { renderStepMarkdown } from "../../../shared/utils/markdown";
import { MISSING_ROLE, showRoleField, useRoleChoiceOptions } from "../../authz/use-authz";
import { MISSING_ENDPOINT, useEndpointChoiceOptions } from "../../endpoints/use-endpoints";
import {
  emptyFlowStep,
  type FlowFormInput,
  type FlowFormOutput,
  flowFormSchema,
  toFlowFormValues,
  toFlowInput,
} from "../schema";
import {
  useCreateFlowMutation,
  useFlowQuery,
  useRestoreFlowMutation,
  useUpdateFlowMutation,
} from "../use-flows";

interface FlowPanelProps {
  domainId: number;
  /** null なら新規作成 */
  flowId: number | null;
  /** 削除済みのドメインでは見るだけにする */
  readOnly: boolean;
  onClose: () => void;
  onCreated: (flow: FlowResponse) => void;
  /** 一覧の前後の遷移フロー（panelSiblings で作る）。追加のパネルでは渡さない */
  siblings?: PanelSiblings;
  /** 閉じたときにフォーカスを戻す、一覧の中の今の遷移フローのリンク */
  returnFocusTo?: () => HTMLElement | null;
}

/** 遷移フローの追加・編集。削除済みの遷移フローと削除済みのドメインの遷移フローは見るだけにする */
export const FlowPanel: React.FC<FlowPanelProps> = ({
  domainId,
  flowId,
  readOnly,
  onClose,
  onCreated,
  siblings,
  returnFocusTo,
}) => {
  const query = useFlowQuery(flowId);
  const restoreMutation = useRestoreFlowMutation(domainId);
  // パネルから復元した後に現れるフォームへフォーカスを移すか。押した復元のボタンは消えるので、
  // J / K で移った後（usePanelAutoFocus が偽）でもフォーカスを body へ外さない
  const [focusFormAfterRestore, setFocusFormAfterRestore] = useState(false);
  // パネルは前後の移動では作り直さないので、別の遷移フローへ移ったら復元の後のフォーカスを持ち越さない
  const [shownFlowId, setShownFlowId] = useState(flowId);
  if (shownFlowId !== flowId) {
    setShownFlowId(flowId);
    setFocusFormAfterRestore(false);
  }
  const flow = query.data && query.data.domainId === domainId ? query.data : undefined;

  return (
    <SidePanel
      title={flowId === null ? "遷移フローの追加" : (flow?.name ?? "遷移フロー")}
      onClose={onClose}
      siblings={siblings}
      itemLabel={flow?.name}
      returnFocusTo={returnFocusTo}
    >
      {flowId === null ? (
        <FlowForm domainId={domainId} flow={null} onCreated={onCreated} />
      ) : !query.data && query.error ? (
        // 取り直しの失敗では入力を消さない（data があればフォームを描き続ける）
        <ErrorState
          title="遷移フローを取得できませんでした"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      ) : !query.data ? (
        <div aria-busy="true" className="flex flex-col gap-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : !flow ? (
        <ErrorState error={null} notFoundMessage="遷移フローが見つかりません。" fullPage={false} />
      ) : flow.deleted || readOnly ? (
        <div className="flex flex-col gap-6">
          {flow.deleted && !readOnly && (
            // 削除済みの遷移フローは管理者だけが取得できる。復元すると詳細のキャッシュが有効な内容に置き換わり、このパネルが編集のフォームになる
            <div className="flex flex-col items-start gap-3">
              <p>この遷移フローは削除済みです。復元すると編集できます。</p>
              <Button
                variant="secondary"
                size="sm"
                outline
                icon={ActionIcons.restore}
                pending={restoreMutation.isPending}
                onClick={() => {
                  // 詳細のキャッシュは mutate の onSuccess より前に書き換わり、その時点でフォームが現れるので、押したときに決める
                  setFocusFormAfterRestore(true);
                  restoreMutation.mutate(flow.id, {
                    onError: () => setFocusFormAfterRestore(false),
                  });
                }}
              >
                復元
              </Button>
            </div>
          )}
          <FlowView flow={flow} />
        </div>
      ) : (
        <FlowForm
          // 別の遷移フローを開いたら、入力を作り直す
          key={flow.id}
          domainId={domainId}
          flow={flow}
          focusOnMount={focusFormAfterRestore}
          onReload={async () => {
            const result = await query.refetch();
            if (result.error) throw result.error;
            return result.data;
          }}
        />
      )}
    </SidePanel>
  );
};

/** 見るだけの表示。名前はパネルの見出しに出す */
const FlowView: React.FC<{ flow: FlowResponse }> = ({ flow }) => (
  <div className="flex flex-col gap-6">
    <DetailSection title="説明">
      <MarkdownOrEmpty content={flow.description} />
    </DetailSection>
    <DetailSection title="ステップ">
      {flow.steps.length > 0 ? (
        <StepList steps={flow.steps}>{(step) => <FlowStepView step={step} />}</StepList>
      ) : (
        emptyValue
      )}
    </DetailSection>
  </div>
);

const FlowStepView: React.FC<{ step: FlowStep }> = ({ step }) => (
  <div className="flex flex-col gap-2">
    {(step.endpoint || step.role) && (
      <dl className={metaListClass}>
        {step.endpoint && (
          <>
            <dt className={metaTermClass}>エンドポイント</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span className="font-mono break-all">{endpointLabel(step.endpoint)}</span>
              {step.endpoint.deleted && <DeletedBadge />}
            </dd>
          </>
        )}
        {step.role && (
          <>
            <dt className={metaTermClass}>ロール</dt>
            <dd className="flex flex-wrap items-center gap-2">
              {step.role.name}
              {step.role.deleted && <DeletedBadge />}
            </dd>
          </>
        )}
      </dl>
    )}
    {step.content && <MarkdownViewer content={step.content} render={renderStepMarkdown} />}
  </div>
);

const NO_STEPS: readonly FlowStep[] = [];

const FlowForm: React.FC<{
  domainId: number;
  flow: FlowResponse | null;
  onCreated?: (flow: FlowResponse) => void;
  /** 最新の内容を取り直す。version の競合のあとに使う */
  onReload?: () => Promise<FlowResponse | undefined>;
  /** パネルを開いた後に現れたときも、最初の入力欄へフォーカスを移す */
  focusOnMount?: boolean;
}> = ({ domainId, flow, onCreated, onReload, focusOnMount = false }) => {
  const createMutation = useCreateFlowMutation(domainId);
  const updateMutation = useUpdateFlowMutation(domainId);
  // パネルを開いたら入力欄へ移る。前後の遷移フローへ移った後は、J / K を続けて使えるよう移さない
  const autoFocus = usePanelAutoFocus() || focusOnMount;
  const formId = useId();
  const { onUploadingChange, saveBlockedReason } = useUploadingState();
  const savedSteps = flow?.steps ?? NO_STEPS;
  // 保存済みのステップが指す削除済みのエンドポイントとロールも選択肢に残す
  const savedEndpoints = useMemo(
    () =>
      savedSteps.flatMap(({ endpoint }) =>
        endpoint ? [{ ...endpoint, endpointId: endpoint.id }] : [],
      ),
    [savedSteps],
  );
  // 送信前の確認にも使うので、フォームが持つ
  const endpoints = useEndpointChoiceOptions(domainId, savedEndpoints);
  const roles = useRoleChoiceOptions(domainId, savedSteps);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<FlowFormInput, unknown, FlowFormOutput>({
    resolver: zodResolver(flowFormSchema),
    mode: "onTouched",
    defaultValues: toFlowFormValues(flow),
  });
  useReportUnsavedChanges(isDirty);
  const saveResult = useSaveResultStatus(isDirty);

  const versionConflict = useVersionConflict({
    current: flow,
    reload: onReload,
    applyLatest: (latest: FlowResponse) => {
      reset(toFlowFormValues(latest));
      saveResult.clear();
    },
    subject: "遷移フロー",
  });

  const onSubmit = (values: FlowFormOutput) => {
    // 選択肢に無いエンドポイントとロールはサーバーが 400 で拒むので、送る前に該当欄で知らせる
    const missingEndpoint = values.steps.findIndex((step) => endpoints.isMissing(step.endpointId));
    if (missingEndpoint >= 0) {
      setError(
        `steps.${missingEndpoint}.endpointId`,
        { message: MISSING_ENDPOINT },
        { shouldFocus: true },
      );
      return;
    }
    const missingRole = values.steps.findIndex((step) => roles.isMissing(step.roleId));
    if (missingRole >= 0) {
      setError(`steps.${missingRole}.roleId`, { message: MISSING_ROLE }, { shouldFocus: true });
      return;
    }
    versionConflict.clearNotice();
    const params = toFlowInput(values);
    if (flow) {
      updateMutation.mutate(
        {
          id: flow.id,
          params: { ...params, version: versionConflict.baseVersion ?? flow.version },
        },
        {
          // パネルは開いたままなので、続けて保存できるよう保存したバージョンを基にする
          onSuccess: (updated) => {
            versionConflict.adopt(updated);
            saveResult.markSaved();
          },
          onError: versionConflict.showConflict,
        },
      );
    } else {
      createMutation.mutate(params, { onSuccess: onCreated });
    }
  };

  const pending = createMutation.isPending || updateMutation.isPending;

  return (
    <form id={formId} onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      {versionConflict.notice}
      <DisabledFieldset disabled={pending}>
        <TextField
          label="名前"
          required
          autoFocus={autoFocus}
          error={errors.name?.message}
          {...register("name")}
        />
        <MarkdownField
          control={control}
          name="description"
          label="説明"
          minRows={3}
          error={errors.description?.message}
          onUploadingChange={onUploadingChange}
        />
        <FlowStepsField
          control={control}
          endpoints={endpoints}
          roles={roles}
          onUploadingChange={onUploadingChange}
        />
      </DisabledFieldset>
      <PanelFooter status={flow && saveResult.element}>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          icon={flow ? ActionIcons.save : ActionIcons.create}
          pending={pending}
          disabledReason={saveBlockedReason}
        >
          {flow ? (versionConflict.overwriting ? "上書き保存" : "保存") : "遷移フローを追加"}
        </Button>
      </PanelFooter>
    </form>
  );
};

/** ステップの一覧。再現手順と同じ部品で、本文の上にエンドポイントとロールを選ぶ欄を置く */
const FlowStepsField: React.FC<{
  control: Control<FlowFormInput, unknown, FlowFormOutput>;
  endpoints: ReturnType<typeof useEndpointChoiceOptions>;
  roles: ReturnType<typeof useRoleChoiceOptions>;
  onUploadingChange: (uploading: boolean) => void;
}> = ({ control, endpoints, roles, onUploadingChange }) => {
  // ステップの本文を入力するたびに再描画しないよう、真偽値だけを購読する
  const hasRoleValue = useWatch({
    control,
    name: "steps",
    compute: (steps) => steps.some((step) => Boolean(step.roleId)),
  });
  const showRoles = showRoleField(roles.options, hasRoleValue);

  return (
    <fieldset className="flex flex-col">
      <legend className={`${labelTextClass} mb-2`}>ステップ</legend>
      <OptionsLoadErrors
        sources={[
          { label: "エンドポイント", query: endpoints.optionsQuery },
          { label: "ロール", query: roles.rolesQuery },
        ]}
      />
      <StepListField
        control={control}
        name="steps"
        stepLabel="ステップ"
        shortLabel="ステップ"
        addLabel="ステップを追加"
        emptyStep={emptyFlowStep}
        onUploadingChange={onUploadingChange}
        renderStepFields={(index) => (
          <div className="flex gap-2">
            <Controller
              control={control}
              name={`steps.${index}.endpointId`}
              render={({ field, fieldState }) => (
                <ComboboxField
                  label="エンドポイント"
                  aria-label={`ステップ ${index + 1} エンドポイント`}
                  className="min-w-0 flex-2"
                  ref={field.ref}
                  clearable
                  listWidth="trigger"
                  options={endpoints.options}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={endpoints.optionsQuery.isLoading ? "読み込み中" : "選択"}
                  // 他の人の削除で、選択肢に無いエンドポイントを指していることがある
                  error={
                    fieldState.error?.message ??
                    (endpoints.isMissing(field.value) ? MISSING_ENDPOINT : undefined)
                  }
                />
              )}
            />
            {showRoles && (
              <Controller
                control={control}
                name={`steps.${index}.roleId`}
                render={({ field, fieldState }) => (
                  <ComboboxField
                    label="ロール"
                    aria-label={`ステップ ${index + 1} ロール`}
                    className="min-w-0 flex-1"
                    ref={field.ref}
                    clearable
                    options={roles.options}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    placeholder={roles.rolesQuery.isLoading ? "読み込み中" : "選択"}
                    error={
                      fieldState.error?.message ??
                      (roles.isMissing(field.value) ? MISSING_ROLE : undefined)
                    }
                  />
                )}
              />
            )}
          </div>
        )}
      />
    </fieldset>
  );
};
