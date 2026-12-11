import { zodResolver } from "@hookform/resolvers/zod";
import {
  domainOrigin,
  ENDPOINT_CONFLICT,
  type EndpointDetailResponse,
  type EndpointInput,
  endpointInputSchema,
  httpMethodValues,
  normalizeOrigin,
  PARAMETER_LOCATION_LABELS,
  parameterLocationValues,
} from "@riskarm/shared";
import type React from "react";
import { useEffect, useId, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import type { z } from "zod";
import { ApiError } from "../../../shared/api/client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, IconButton } from "../../../shared/components/button";
import { ComboboxField, toTextOptions } from "../../../shared/components/combobox-field";
import { missingOptionLabel } from "../../../shared/components/data-table";
import { emptyValue } from "../../../shared/components/detail-section";
import { ErrorState } from "../../../shared/components/error-state";
import {
  CheckboxField,
  SelectField,
  TextAreaField,
  TextField,
} from "../../../shared/components/field";
import { findPanelLink } from "../../../shared/components/panel-link";
import {
  PanelFooter,
  type PanelSiblings,
  SidePanel,
  usePanelAutoFocus,
  useReportUnsavedChanges,
} from "../../../shared/components/side-panel";
import { Skeleton } from "../../../shared/components/skeleton";
import { fieldErrorClass, metaListClass, metaTermClass } from "../../../shared/components/styles";
import { useVersionConflict } from "../../../shared/components/version-conflict";
import { useAuth } from "../../auth/auth-context";
import { assigneeIdOf, assigneeOptions, assigneeValue } from "../../users/assignee-options";
import { useUserOptionsQuery } from "../../users/use-users";
import { formatParameters } from "../endpoint-import";
import {
  useCreateEndpointMutation,
  useEndpointQuery,
  useRestoreEndpointMutation,
  useUpdateEndpointMutation,
} from "../use-endpoints";

/** 開いているエンドポイントのパネル（`?endpoint=ID`、追加は "new"） */
export const ENDPOINT_PANEL_PARAM = "endpoint";

type FormInput = EndpointInput;
type FormOutput = z.output<typeof endpointInputSchema>;

/** 編集のパネルの下に置く、エンドポイントに関連する内容（スキャン記録） */
export type EndpointRelatedSection = React.ComponentType<{ domainId: number; endpointId: number }>;

interface EndpointFormPanelProps {
  domainId: number;
  domainUrl: string;
  /** null なら新規作成 */
  endpointId: number | null;
  /** 削除済みのドメインでは見るだけにする */
  readOnly?: boolean;
  onClose: () => void;
  /** 一覧の前後のエンドポイント（panelSiblings で作る）。追加のパネルでは渡さない */
  siblings?: PanelSiblings;
  /** scan-runs は endpoints を import するので、循環しないようルートの定義（app-routes.tsx）から受け取る */
  relatedSection: EndpointRelatedSection;
}

/** エンドポイントの作成・編集。開いている対象は呼び出し側が URL で持つ */
export const EndpointFormPanel: React.FC<EndpointFormPanelProps> = ({
  domainId,
  domainUrl,
  endpointId,
  readOnly = false,
  onClose,
  siblings,
  relatedSection: RelatedSection,
}) => {
  const query = useEndpointQuery(endpointId);
  const createMutation = useCreateEndpointMutation(domainId);
  const updateMutation = useUpdateEndpointMutation(domainId);
  const restoreMutation = useRestoreEndpointMutation(domainId);
  const isAdmin = useAuth().user?.isAdmin ?? false;
  const formId = useId();
  // フォームを作り直したら（別のエンドポイントへ移ったら）、前のフォームの保存の待ちと結果を引き継がない。
  // reset で前の保存から購読を外すと、その保存の onSuccess（パネルを閉じる）と onError も呼ばれなくなる
  const formKey = endpointId === null ? "new" : query.data?.id;
  const [shownFormKey, setShownFormKey] = useState(formKey);
  // 競合の後に「上書き保存」にするか
  const [overwriting, setOverwriting] = useState(false);
  // パネルから復元した後に現れるフォームへフォーカスを移すか。押した復元のボタンは消えるので、
  // J / K で移った後（usePanelAutoFocus が偽）でもフォーカスを body へ外さない
  const [focusFormAfterRestore, setFocusFormAfterRestore] = useState(false);
  if (shownFormKey !== formKey) {
    setShownFormKey(formKey);
    setOverwriting(false);
    setFocusFormAfterRestore(false);
  }
  const { reset: resetCreate } = createMutation;
  const { reset: resetUpdate } = updateMutation;
  // biome-ignore lint/correctness/useExhaustiveDependencies: フォームが変わったときだけ外す
  useEffect(() => {
    resetCreate();
    resetUpdate();
  }, [formKey]);
  // 別のドメインのものは開かない。削除済みのものと削除済みのドメインのものは見るだけにする
  const inDomain = query.data?.domainId === domainId;
  const viewOnly = inDomain && (query.data?.deleted || readOnly);
  const editable = inDomain && !viewOnly;
  const title =
    endpointId === null
      ? "エンドポイントの追加"
      : query.data && query.data.domainId === domainId
        ? `${query.data.method} ${query.data.path}`
        : "エンドポイント";
  const showsForm = endpointId === null || Boolean(editable);
  const formProps = {
    formId,
    domainUrl,
    createMutation,
    updateMutation,
    onOverwritingChange: setOverwriting,
    onDone: onClose,
  };

  return (
    <SidePanel
      title={title}
      onClose={onClose}
      siblings={siblings}
      itemLabel={query.data && `${query.data.method} ${query.data.path}`}
      // 一覧のパスのリンクへ戻す（閉じると URL が変わり、開いた時の要素が残らないことがある）
      returnFocusTo={() =>
        endpointId === null ? null : findPanelLink(ENDPOINT_PANEL_PARAM, endpointId)
      }
    >
      {showsForm && (
        <PanelFooter>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            icon={endpointId === null ? ActionIcons.create : ActionIcons.save}
            pending={createMutation.isPending || updateMutation.isPending}
          >
            {endpointId === null ? "エンドポイントを追加" : overwriting ? "上書き保存" : "保存"}
          </Button>
        </PanelFooter>
      )}
      {endpointId === null ? (
        <EndpointForm {...formProps} />
      ) : !query.data && query.error ? (
        // 取り直しの失敗では入力を消さない（data があればフォームを描き続ける）
        <ErrorState
          title="エンドポイントを取得できませんでした"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      ) : query.data && viewOnly ? (
        <div className="flex flex-col gap-6">
          {query.data.deleted && !readOnly && (
            // 復元すると詳細のキャッシュが有効な内容に置き換わり、このパネルが編集のフォームになる
            <div className="flex flex-col items-start gap-3">
              <p>
                {isAdmin
                  ? "このエンドポイントは削除済みです。復元すると編集できます。"
                  : "このエンドポイントは削除済みです。管理者が復元すると編集できます。"}
              </p>
              {isAdmin && (
                <Button
                  variant="secondary"
                  size="sm"
                  outline
                  icon={ActionIcons.restore}
                  pending={restoreMutation.isPending}
                  onClick={() => {
                    // 詳細のキャッシュは mutate の onSuccess より前に書き換わり、その時点でフォームが現れるので、押したときに決める
                    setFocusFormAfterRestore(true);
                    restoreMutation.mutate(query.data.id, {
                      onError: () => setFocusFormAfterRestore(false),
                    });
                  }}
                >
                  復元
                </Button>
              )}
            </div>
          )}
          <EndpointView endpoint={query.data} domainUrl={domainUrl} />
          <RelatedSection domainId={domainId} endpointId={query.data.id} />
        </div>
      ) : query.data && !editable ? (
        <ErrorState
          error={null}
          notFoundMessage="エンドポイントが見つかりません。"
          fullPage={false}
        />
      ) : !query.data ? (
        <div aria-busy="true" className="flex flex-col gap-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <EndpointForm
            // 別のエンドポイントを開いたら、入力を作り直す
            key={query.data.id}
            {...formProps}
            endpoint={query.data}
            focusOnMount={focusFormAfterRestore}
            onReload={async () => {
              const result = await query.refetch();
              if (result.error) throw result.error;
              return result.data;
            }}
          />
          <RelatedSection domainId={domainId} endpointId={query.data.id} />
        </div>
      )}
    </SidePanel>
  );
};

/** 見るだけの表示。一覧で省略したパスやオリジンも、折り返して全文を示す */
const EndpointView: React.FC<{ endpoint: EndpointDetailResponse; domainUrl: string }> = ({
  endpoint,
  domainUrl,
}) => {
  const users = useUserOptionsQuery();
  const { assigneeUserId } = endpoint;
  return (
    <dl className={metaListClass}>
      <dt className={metaTermClass}>メソッド</dt>
      <dd className="font-mono">{endpoint.method}</dd>
      <dt className={metaTermClass}>パス</dt>
      <dd className="font-mono break-all">{endpoint.path}</dd>
      <dt className={metaTermClass}>オリジン</dt>
      {/* 空のオリジンは一覧と同じく、ドメインのオリジンを薄い文字で示す */}
      <dd className={`break-all ${endpoint.origin ? "" : "text-text-secondary"}`}>
        {endpoint.origin || domainOrigin(domainUrl)}
      </dd>
      <dt className={metaTermClass}>説明</dt>
      <dd className="whitespace-pre-wrap">{endpoint.description || emptyValue}</dd>
      <dt className={metaTermClass}>パラメータ</dt>
      <dd>{formatParameters(endpoint.parameters) || emptyValue}</dd>
      <dt className={metaTermClass}>担当者</dt>
      <dd>
        {assigneeUserId === null
          ? "未割当"
          : (users.data?.find((user) => user.id === assigneeUserId)?.label ??
            missingOptionLabel("担当者", users))}
      </dd>
    </dl>
  );
};

const METHOD_OPTIONS = toTextOptions(httpMethodValues);

const EndpointForm: React.FC<{
  /** 送信のボタンはパネルの下端に置くので、form 属性でこの id を指す */
  formId: string;
  domainUrl: string;
  createMutation: ReturnType<typeof useCreateEndpointMutation>;
  updateMutation: ReturnType<typeof useUpdateEndpointMutation>;
  endpoint?: EndpointDetailResponse;
  /** 最新の内容を取り直す。version の競合のあとに使う */
  onReload?: () => Promise<EndpointDetailResponse | undefined>;
  /** 保存のボタンを「上書き保存」にするか */
  onOverwritingChange: (overwriting: boolean) => void;
  onDone: () => void;
  /** パネルを開いた後に現れたときも、最初の入力欄へフォーカスを移す */
  focusOnMount?: boolean;
}> = ({
  formId,
  domainUrl,
  createMutation,
  updateMutation,
  endpoint,
  onReload,
  onOverwritingChange: setOverwriting,
  onDone,
  focusOnMount = false,
}) => {
  // パネルを開いたら入力へ移る。前後のエンドポイントへ移った後は、J / K を続けて使えるよう移さない
  const autoFocus = usePanelAutoFocus() || focusOnMount;
  const users = useUserOptionsQuery();
  const [applyAssigneeToTestItems, setApplyAssigneeToTestItems] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isDirty, dirtyFields },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(endpointInputSchema),
    mode: "onTouched",
    defaultValues: {
      method: endpoint?.method ?? "GET",
      path: endpoint?.path ?? "",
      origin: endpoint?.origin ?? "",
      description: endpoint?.description ?? "",
      parameters: endpoint?.parameters ?? [],
      assigneeUserId: endpoint?.assigneeUserId ?? null,
    },
  });
  const parameters = useFieldArray({ control, name: "parameters" });
  useReportUnsavedChanges(isDirty || applyAssigneeToTestItems);

  const versionConflict = useVersionConflict({
    current: endpoint,
    reload: onReload,
    applyLatest: (latest) => {
      // 最新の担当者を確かめずに診断項目へ反映しないよう、チェックも外す
      setApplyAssigneeToTestItems(false);
      reset({
        method: latest.method,
        path: latest.path,
        origin: latest.origin,
        description: latest.description,
        parameters: latest.parameters,
        assigneeUserId: latest.assigneeUserId,
      });
    },
    subject: "エンドポイント",
    isVersionConflict: (error) =>
      (error.data as { code?: unknown } | null)?.code === ENDPOINT_CONFLICT.VERSION,
  });
  const { overwriting } = versionConflict;
  useEffect(() => setOverwriting(overwriting), [overwriting, setOverwriting]);

  // 409 のうち version の競合は、最新のバージョンを取り直して再送できるようにする（入力は残す）。
  // 重複はキーを直すしかないので、理由だけを示す
  const showConflict = async (error: Error) => {
    if (await versionConflict.showConflict(error)) return;
    if (error instanceof ApiError && error.status === 409)
      versionConflict.showMessage(error.message);
  };

  const onSubmit = (values: FormOutput) => {
    versionConflict.clearNotice();
    if (endpoint) {
      // 担当者は変えたときか診断項目へ反映するときだけ送る。
      // 開いた後にユーザーが削除されていても、他の項目の保存を担当者の不一致で失敗させない
      const { assigneeUserId, ...rest } = values;
      const sendsAssignee = dirtyFields.assigneeUserId || applyAssigneeToTestItems;
      updateMutation.mutate(
        {
          id: endpoint.id,
          params: {
            ...rest,
            ...(sendsAssignee && { assigneeUserId, applyAssigneeToTestItems }),
            version: versionConflict.baseVersion ?? endpoint.version,
          },
        },
        { onSuccess: onDone, onError: showConflict },
      );
    } else {
      createMutation.mutate(values, { onSuccess: onDone, onError: showConflict });
    }
  };

  return (
    <form id={formId} onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      {versionConflict.notice}
      <div className="flex gap-3">
        <Controller
          control={control}
          name="method"
          render={({ field, fieldState }) => (
            <ComboboxField
              label="メソッド"
              required
              autoFocus={autoFocus}
              className="w-36 shrink-0"
              ref={field.ref}
              freeText
              options={METHOD_OPTIONS}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
            />
          )}
        />
        <TextField
          label="パス"
          required
          className="flex-1"
          placeholder="/users/{id}"
          error={errors.path?.message}
          {...register("path")}
        />
      </div>
      <TextField
        label="オリジン"
        type="url"
        placeholder={normalizeOrigin(domainUrl) ?? "https://api.example.com"}
        error={errors.origin?.message}
        {...register("origin")}
      />
      <TextAreaField
        label="説明"
        rows={3}
        error={errors.description?.message}
        {...register("description")}
      />
      <div className="flex flex-col gap-2">
        <Controller
          control={control}
          name="assigneeUserId"
          render={({ field, fieldState }) => (
            <ComboboxField
              label="担当者"
              ref={field.ref}
              options={[
                // 選択肢の取得前や、選択肢に無い担当者でも今の値を残す
                ...(field.value != null && !users.data?.some((user) => user.id === field.value)
                  ? [{ value: String(field.value), label: missingOptionLabel("担当者", users) }]
                  : []),
                ...assigneeOptions(users.data ?? []),
              ]}
              value={assigneeValue(field.value ?? null)}
              onChange={(value) => field.onChange(assigneeIdOf(value))}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
            />
          )}
        />
        {endpoint && (
          <CheckboxField
            label="診断項目の担当者にも設定する"
            checked={applyAssigneeToTestItems}
            onChange={(event) => setApplyAssigneeToTestItems(event.target.checked)}
          />
        )}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-text-primary mb-2">パラメータ</legend>
        {parameters.fields.map((field, index) => (
          <div key={field.id} className="flex items-start gap-2">
            <TextField
              compact
              aria-label={`パラメータ ${index + 1} の名前`}
              className="flex-1"
              inputClassName="w-full"
              error={errors.parameters?.[index]?.name?.message}
              {...register(`parameters.${index}.name`)}
            />
            <SelectField
              compact
              aria-label={`パラメータ ${index + 1} の位置`}
              {...register(`parameters.${index}.in`)}
            >
              {parameterLocationValues.map((location) => (
                <option key={location} value={location}>
                  {PARAMETER_LOCATION_LABELS[location]}
                </option>
              ))}
            </SelectField>
            <CheckboxField
              label="必須"
              className="pt-1.5"
              {...register(`parameters.${index}.required`)}
            />
            <IconButton
              icon={ActionIcons.delete}
              label={`パラメータ ${index + 1} を削除`}
              onClick={() => parameters.remove(index)}
            />
          </div>
        ))}
        {errors.parameters?.message && (
          <p className={fieldErrorClass}>{errors.parameters.message}</p>
        )}
        <Button
          variant="secondary"
          size="sm"
          outline
          icon={ActionIcons.create}
          className="self-start"
          onClick={() => parameters.append({ name: "", in: "query", required: false })}
        >
          パラメータを追加
        </Button>
      </fieldset>
    </form>
  );
};
