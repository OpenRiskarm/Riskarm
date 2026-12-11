import { zodResolver } from "@hookform/resolvers/zod";
import type { FindingLocationInput } from "@riskarm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { LayoutTemplate, TriangleAlert } from "lucide-react";
import type React from "react";
import { lazy, Suspense, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useForm } from "react-hook-form";
import { describeError } from "../../../shared/api/query-client";
import { templatesKeys } from "../../../shared/api/query-keys";
import { ActionIcons } from "../../../shared/components/action-icons";
import { AnimatedSlot } from "../../../shared/components/animated-slot";
import { Button } from "../../../shared/components/button";
import { useConfirm } from "../../../shared/components/confirm-dialog";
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
import { FindingRefScope } from "../../../shared/components/finding-content/finding-ref-scope";
import {
  BLANK_TEMPLATE_FIELDS,
  type TemplateFields,
  templateReplacedFields,
  templateToFormValues,
} from "../../../shared/components/finding-content/template-fields";
import { FormCancelLink } from "../../../shared/components/form-cancel-link";
import { DraftRestoreBanner, DraftSavedStatus } from "../../../shared/components/form-draft-notice";
import { FormSection } from "../../../shared/components/form-section";
import {
  hasLeftoverMarker,
  LEFTOVER_MESSAGE,
} from "../../../shared/components/markdown-editor/leftover-markers";
import { useUploadingState } from "../../../shared/components/markdown-editor/use-uploading-state";
import { SidePanel } from "../../../shared/components/side-panel";
import { SkeletonBlock } from "../../../shared/components/skeleton";
import { errorBoxClass, warningBoxClass } from "../../../shared/components/styles";
import { toast } from "../../../shared/components/toast";
import { type DraftSubmission, useFormDraft } from "../../../shared/hooks/use-form-draft";
import { MISSING_ROLE } from "../../authz/use-authz";
import { MISSING_ENDPOINT } from "../../endpoints/use-endpoints";
import { MISSING_FLOW, useFlowChoiceOptions } from "../../flows/use-flows";
import { fetchTemplateApi, type Template } from "../../templates/api";
import { useTemplateOptionsQuery } from "../../templates/use-templates";
import type { Finding } from "../api";
import {
  emptyLocationRow,
  type FindingFormData,
  type FindingFormInput,
  findingFormSchema,
  fromLocationRows,
  toLocationRows,
} from "../schema";
import { FindingFlowField } from "./finding-flow-field";
import { FormFindingLinks } from "./finding-links-section";
import {
  FindingLocationField,
  OTHER_NOT_SPLIT,
  useLocationEndpointOptions,
  useLocationRoleOptions,
} from "./finding-location-field";
import { TemplatePickerDialog } from "./template-picker-dialog";

// プレビューの中身は報告書の紙面の部品と書体を使うので、開いたときに初めて読み込む。
// 読み込みに失敗しても入力中のフォームは残し、パネルに失敗を出す
const FindingFormPreview = lazy(() =>
  import("./finding-form-preview").then(
    (module) => ({ default: module.FindingFormPreview }),
    (error: unknown) => {
      console.error("プレビューの読み込みに失敗しました", error);
      return {
        default: () => (
          <p role="alert" className={`${errorBoxClass} text-sm`}>
            プレビューを読み込めませんでした。ページを再読み込みしてください
          </p>
        ),
      };
    },
  ),
);

/** 編集画面がフォームの外で同じ Finding を更新する（担当者の変更など）ときに使う */
export interface FindingFormHandle {
  /** 入力の元になっているバージョン。復元した下書きでは下書きのバージョン、rebaseDraft の後は進めたバージョン */
  getBaseVersion: () => number | undefined;
  /** フォームの外の更新でバージョンが from から to へ進んだ。下書きの基準も進める */
  rebaseDraft: (from: number, to: number) => void;
  /** 保存で拒まれた診断項目（削除済みなど）を、削除済みとして示し外せるようにする */
  rejectTestItems: (testItemIds: readonly number[]) => void;
  /** 未保存の変更がある */
  isDirty: () => boolean;
  /**
   * 入力を最新の内容に置き換える。作り直さないので、右の列のフォーカスと提案中の下書きは残り、
   * 入力の元のバージョンは latest のバージョンになる
   */
  reload: (latest: Finding) => void;
}

/** フォームに入れる内容。保存済みの Finding か、更新履歴のバージョンの内容（バージョンは今の値のまま） */
type FindingFormSource = RestoredFindingContent & { version?: number };

/** 更新履歴のバージョンから入れる内容。進捗や担当者は含めない */
export type RestoredFindingContent = Pick<
  Finding,
  keyof TemplateFields | "locations" | "testItems" | "flows"
>;

const formValuesOf = (
  initialData: FindingFormSource | undefined,
  defaults: Partial<FindingFormInput> | undefined,
): FindingFormInput => ({
  ...(initialData ? templateToFormValues(initialData) : BLANK_TEMPLATE_FIELDS),
  locations: initialData?.locations.length
    ? toLocationRows(initialData.locations)
    : [{ ...emptyLocationRow }],
  testItems: initialData?.testItems ?? [],
  flowIds: initialData?.flows.map((flow) => flow.id) ?? [],
  version: initialData?.version,
  ...defaults,
});

export interface FindingFormProps {
  /** 発生箇所に選べるエンドポイントのドメイン */
  domainId: number;
  initialData?: Finding;
  /** 新規作成で最初に入れておく値（診断項目から Finding を作成するときなど） */
  defaults?: Partial<FindingFormInput>;
  onSubmit: (
    data: FindingContentParams & {
      locations: FindingLocationInput[];
      testItemIds: number[];
      flowIds: number[];
      version?: number;
    },
    /** 下書きの後始末。保存に成功したら clear を呼ぶ（useSubmitForm が呼ぶ） */
    submission: DraftSubmission,
  ) => Promise<void>;
  /** 保存中。フォームを入力不可にし、送信ボタンを保存中の表示にする */
  isLoading?: boolean;
  conflictError?: string | null;
  onResolveConflict?: () => void;
  submitLabel?: string;
  /** 「キャンセル」で戻る画面 */
  cancelTo: string;
  draftKey?: string;
  handleRef?: React.Ref<FindingFormHandle>;
  /** 右の列（担当者・レビュアーなど）。フォームの外に置く。関数ならフォームに未保存の変更があるかを受け取る */
  aside?: React.ReactNode | ((state: { dirty: boolean }) => React.ReactNode);
  /** 渡すと右の列を折りたためる。折りたたんだ帯に出す */
  collapsedAsideSummary?: React.ReactNode;
  /** 更新履歴のバージョンの内容。保存済みの内容を既定値に残したまま、入力を置き換える */
  restored?: RestoredFindingContent;
  /** 提案中の下書きを復元して、バージョンの内容を置き換えたときに呼ぶ */
  onRestoredReplaced?: () => void;
}

export const FindingForm: React.FC<FindingFormProps> = ({
  domainId,
  initialData,
  defaults,
  onSubmit,
  isLoading = false,
  conflictError = null,
  onResolveConflict,
  submitLabel = "保存",
  cancelTo,
  draftKey,
  handleRef,
  aside,
  collapsedAsideSummary,
  restored,
  onRestoredReplaced,
}) => {
  const formId = useId();
  const { onUploadingChange, saveBlockedReason } = useUploadingState();

  const { data: templates } = useTemplateOptionsQuery();
  const [isTemplatePickerOpen, setIsTemplatePickerOpen] = useState(false);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const templateButtonAreaRef = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();
  const queryClient = useQueryClient();

  const form = useForm<FindingFormInput, unknown, FindingFormData>({
    resolver: zodResolver(findingFormSchema),
    defaultValues: formValuesOf(initialData, defaults),
    mode: "onTouched",
  });
  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    formState: { errors, isDirty },
  } = form;
  const endpointOptions = useLocationEndpointOptions(domainId, initialData?.locations);
  const roleOptions = useLocationRoleOptions(domainId, initialData?.locations);
  const flowOptions = useFlowChoiceOptions(domainId, initialData?.flows, watch("flowIds"));
  // バージョンの紐づけは保存済みの紐づけに加えない。今は紐づいていない削除済みの参照をサーバーは受け付けないので、
  // 選択肢に無いものとして示して外させる。バージョンは入力の元のバージョン（競合の検知に使う）のまま変えない
  const restoredValues = useMemo(
    () => restored && formValuesOf({ ...restored, version: form.getValues("version") }, defaults),
    [restored, defaults, form],
  );
  const draft = useFormDraft({
    draftKey,
    form,
    serverVersion: initialData?.version,
    restored: restoredValues,
    onRestoredReplaced,
  });
  // 検証の誤り（errors）は送信のたびに置き換わるので、保存で拒まれた項目は別に持つ
  const [rejectedTestItemIds, setRejectedTestItemIds] = useState<readonly number[]>([]);
  // バージョンの診断項目のうち、削除済みで今は紐づいていないものはサーバーが拒むので、保存の前から示す
  const restoredRejectedIds = useMemo(() => {
    const linked = new Set(initialData?.testItems.map((item) => item.id));
    return (restored?.testItems ?? [])
      .filter((item) => item.deleted && !linked.has(item.id))
      .map((item) => item.id);
  }, [restored, initialData?.testItems]);
  useImperativeHandle(
    handleRef,
    () => ({
      getBaseVersion: draft.baseVersion,
      rebaseDraft: draft.rebase,
      isDirty: () => form.formState.isDirty,
      reload: (latest) => {
        form.reset(formValuesOf(latest, defaults));
        setRejectedTestItemIds([]);
      },
      rejectTestItems: (testItemIds) => {
        const rejected = new Set(testItemIds);
        form.setValue(
          "testItems",
          (form.getValues("testItems") ?? []).map((item) =>
            rejected.has(item.id) ? { ...item, deleted: true } : item,
          ),
        );
        setRejectedTestItemIds(testItemIds);
      },
    }),
    [draft.baseVersion, draft.rebase, form, defaults],
  );

  const watchedTitle = watch("title");

  const handleApplyTemplate = async (templateId: number) => {
    setIsApplyingTemplate(true);
    try {
      await applyTemplate(templateId);
    } finally {
      // 挿入中は入力を止めているので、選択のダイアログを閉じたときのフォーカスは「テンプレートから挿入」へ戻らない。
      // 入力を戻してから移す
      flushSync(() => setIsApplyingTemplate(false));
      templateButtonAreaRef.current?.querySelector("button")?.focus();
    }
  };

  const applyTemplate = async (templateId: number) => {
    let templateData: Template;
    try {
      // 選択のダイアログで置き換わる欄を示したときの内容で挿入するよう、取得済みの詳細を使う
      templateData = await queryClient.ensureQueryData({
        queryKey: templatesKeys.detail(templateId),
        queryFn: () => fetchTemplateApi(templateId),
      });
    } catch (error) {
      console.error("テンプレートの取得に失敗しました", error);
      toast.error("テンプレートの取得に失敗しました", { description: describeError(error) });
      return;
    }
    const templateValues = templateToFormValues(templateData);
    const currentValues = getValues();
    const replaced = templateReplacedFields(currentValues, templateValues);
    if (
      replaced.length > 0 &&
      !(await confirm({
        title: "テンプレートの内容に置き換えますか？",
        body: (
          <div className="flex flex-col gap-2">
            <p>次の項目を置き換えます。</p>
            <ul className="list-disc pl-5">
              {replaced.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </div>
        ),
        confirmLabel: "置き換える",
        danger: true,
      }))
    ) {
      return;
    }

    // テンプレートの項目だけを置き換える。reset は useFieldArray の行を作り直すので、
    // テンプレートで変えない発生箇所（ドメインごとのエンドポイント）と紐づけた診断項目の行まで消えてから作り直される
    const fields = Object.keys(templateValues) as (keyof typeof templateValues)[];
    for (const field of fields) {
      form.setValue(field, templateValues[field], { shouldDirty: true });
    }
    form.clearErrors(fields);

    toast.success(`テンプレート「${templateData.title}」を挿入しました`);
  };

  const handleFormSubmit = async (data: FindingFormData) => {
    // 選択肢に無いエンドポイントはサーバーが 400 で拒むので、送る前に該当欄で知らせる
    const missingIndex = data.locations.findIndex((row) =>
      endpointOptions.isMissing(row.endpointId),
    );
    if (missingIndex >= 0) {
      form.setError(
        `locations.${missingIndex}.endpointId`,
        { message: MISSING_ENDPOINT },
        { shouldFocus: true },
      );
      return;
    }
    const missingRoleIndex = data.locations.findIndex((row) => roleOptions.isMissing(row.roleId));
    if (missingRoleIndex >= 0) {
      form.setError(
        `locations.${missingRoleIndex}.roleId`,
        { message: MISSING_ROLE },
        { shouldFocus: true },
      );
      return;
    }
    const notSplitIndex = data.locations.findIndex(endpointOptions.isOtherNotSplit);
    if (notSplitIndex >= 0) {
      form.setError(
        `locations.${notSplitIndex}.roleId`,
        { message: OTHER_NOT_SPLIT },
        { shouldFocus: true },
      );
      return;
    }

    if (data.flowIds.some((id) => flowOptions.isMissing(String(id)))) {
      form.setError("flowIds", { message: MISSING_FLOW }, { shouldFocus: true });
      return;
    }

    const submission = draft.beginSubmission();
    await onSubmit(
      {
        ...formValuesToParams(data),
        locations: fromLocationRows(data.locations),
        testItemIds: data.testItems.map((item) => item.id),
        flowIds: data.flowIds,
        // 表示している内容のバージョン（フォームの値）。取り直しで initialData が新しくなっても、入力の元のバージョンで送る
        version: data.version,
      },
      submission,
    );
  };

  const formBusy = isLoading || isApplyingTemplate;

  return (
    <FindingRefScope domainId={domainId} excludeId={initialData?.id}>
      <EditorLayout
        formId={formId}
        onSubmit={handleSubmit(handleFormSubmit)}
        asideLabel="Findingの情報"
        aside={typeof aside === "function" ? aside({ dirty: isDirty }) : aside}
        collapsedSummary={collapsedAsideSummary}
        footer={
          <>
            <DraftSavedStatus savedAt={draft.savedAt} />
            <FormCancelLink
              to={cancelTo}
              unsaved={isDirty}
              draftKey={draftKey}
              pending={isLoading}
            />
            <Button
              variant="secondary"
              outline
              icon={ActionIcons.preview}
              aria-expanded={isPreviewOpen}
              onClick={() => setIsPreviewOpen((open) => !open)}
            >
              プレビュー
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              icon={initialData ? ActionIcons.save : ActionIcons.create}
              pending={isLoading}
              // 挿入中に保存すると、テンプレートの内容が入る前の入力を送ってしまう
              disabledReason={
                saveBlockedReason ??
                (isApplyingTemplate ? "テンプレートを挿入しています" : undefined)
              }
            >
              {submitLabel}
            </Button>
          </>
        }
      >
        {/* 挿入が終わると入力が置き換わるので、挿入中も入力を止める */}
        <DisabledFieldset disabled={formBusy}>
          <AnimatedSlot parentGap={8} side="bottom">
            {conflictError && (
              <ConflictNotice message={conflictError} onResolve={onResolveConflict} />
            )}
          </AnimatedSlot>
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
              placeholder="例: SQLインジェクション脆弱性"
              error={errors.title?.message}
              warning={hasLeftoverMarker(watchedTitle ?? "") ? LEFTOVER_MESSAGE : undefined}
              {...register("title")}
            />

            {templates && templates.length > 0 && (
              <div ref={templateButtonAreaRef}>
                <Button
                  variant="secondary"
                  outline
                  icon={LayoutTemplate}
                  onClick={() => setIsTemplatePickerOpen(true)}
                >
                  テンプレートから挿入
                </Button>
              </div>
            )}
            {isTemplatePickerOpen && templates && (
              <TemplatePickerDialog
                domainId={domainId}
                templates={templates}
                currentValues={getValues()}
                onSelect={(templateId) => {
                  // 確認のダイアログを重ねないよう、選択のダイアログを閉じてから挿入する
                  setIsTemplatePickerOpen(false);
                  handleApplyTemplate(templateId);
                }}
                onClose={() => setIsTemplatePickerOpen(false)}
              />
            )}
          </FormSection>

          <RiskEvaluationSection form={form} onUploadingChange={onUploadingChange} />

          <FormSection title="発生箇所" variant="marked">
            <div className="min-w-0">
              <FindingLocationField
                control={control}
                setValue={form.setValue}
                domainId={domainId}
                endpointOptions={endpointOptions}
                roleOptions={roleOptions}
              />
            </div>
          </FormSection>

          {(flowOptions.options.length > 0 || flowOptions.flowsQuery.isError) && (
            <FormSection title="遷移フロー" variant="marked">
              <FindingFlowField control={control} flowOptions={flowOptions} />
            </FormSection>
          )}

          <FormSection title="関連する診断項目・認可" variant="marked">
            <FormFindingLinks
              control={control}
              setValue={form.setValue}
              domainId={domainId}
              endpointOptions={endpointOptions.options}
              roleOptions={roleOptions.options}
              rejectedTestItemIds={[...rejectedTestItemIds, ...restoredRejectedIds]}
            />
          </FormSection>

          <ContentSection form={form} onUploadingChange={onUploadingChange} />
          <ReferencesSection form={form} />
        </DisabledFieldset>
        {isPreviewOpen && (
          <SidePanel title="プレビュー" onClose={() => setIsPreviewOpen(false)}>
            <Suspense fallback={<SkeletonBlock rows={6} rowClassName="h-5 w-full" />}>
              <FindingFormPreview
                control={control}
                domainId={domainId}
                initialData={initialData}
                endpointOptions={endpointOptions}
                roleOptions={roleOptions}
                flows={flowOptions.flowsQuery.data}
              />
            </Suspense>
          </SidePanel>
        )}
      </EditorLayout>
    </FindingRefScope>
  );
};

/** 保存が他の更新と競合したときの注意。入力は残したまま、最新の内容に置き換える操作を出す */
export const ConflictNotice: React.FC<{
  message: string;
  onResolve?: () => void;
}> = ({ message, onResolve }) => (
  <div role="alert" className={`flex items-start gap-3 text-warning-text ${warningBoxClass}`}>
    <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
    <div className="flex flex-1 flex-col gap-2 text-sm">
      <p className="font-semibold">更新の競合が検知されました</p>
      <p>{message}</p>
      {onResolve && (
        <Button
          variant="secondary"
          size="sm"
          icon={ActionIcons.reload}
          onClick={onResolve}
          className="self-start"
        >
          最新データを読み込む
        </Button>
      )}
    </div>
  </div>
);
