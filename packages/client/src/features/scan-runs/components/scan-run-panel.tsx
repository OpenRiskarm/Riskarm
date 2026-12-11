import { zodResolver } from "@hookform/resolvers/zod";
import type { ScanRunResponse } from "@riskarm/shared";
import type React from "react";
import { useId, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { ComboboxField, toTextOptions } from "../../../shared/components/combobox-field";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { TextAreaField, TextField } from "../../../shared/components/field";
import { MarkdownField } from "../../../shared/components/markdown-editor/markdown-field";
import { type RowAction, RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { useSaveResultStatus } from "../../../shared/components/save-status";
import {
  PanelFooter,
  type PanelSiblings,
  SidePanel,
  usePanelAutoFocus,
  useReportUnsavedChanges,
} from "../../../shared/components/side-panel";
import { useVersionConflict } from "../../../shared/components/version-conflict";
import { domainPaths } from "../../../shared/domain-outlet";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { formatDateTime } from "../../../shared/utils/date";
import { useAuth } from "../../auth/auth-context";
import {
  type ScanRunFormInput,
  type ScanRunFormOutput,
  scanRunFormSchema,
  toDateTimeLocal,
  toScanRunInput,
} from "../schema";
import {
  useCreateScanRunMutation,
  useDeleteScanRunMutation,
  useScanToolsQuery,
  useUpdateScanRunMutation,
} from "../use-scan-runs";
import { ScanRunEndpointField } from "./scan-run-endpoint-field";
import { ScanRunFiles } from "./scan-run-files";

interface ScanRunPanelProps {
  domainId: number;
  /** null なら新規作成 */
  run: ScanRunResponse | null;
  /** 削除済みのドメインでは見るだけにする */
  readOnly: boolean;
  onClose: () => void;
  /** 作成した記録を開き直す。ファイルは作成の後に添付する */
  onCreated: (run: ScanRunResponse) => void;
  /** 最新の記録を取り直す。version の競合のあとに使う */
  onReload: () => Promise<ScanRunResponse | undefined>;
  /** 一覧の前後の記録（panelSiblings で作る）。追加のパネルでは渡さない */
  siblings?: PanelSiblings;
  /** 閉じたときにフォーカスを戻す、一覧の中の今の記録のリンク */
  returnFocusTo?: () => HTMLElement | null;
}

function toFormValues(run: ScanRunResponse | null): ScanRunFormInput {
  return {
    tool: run?.tool ?? "",
    command: run?.command ?? "",
    note: run?.note ?? "",
    executedAt: toDateTimeLocal(run?.executedAt ?? new Date().toISOString()),
    endpoints: (run?.endpoints ?? []).map((endpoint) => ({ endpointId: String(endpoint.id) })),
  };
}

/** スキャン記録の作成・編集と、実行結果のファイル */
export const ScanRunPanel: React.FC<ScanRunPanelProps> = ({
  domainId,
  run,
  readOnly,
  onClose,
  onCreated,
  onReload,
  siblings,
  returnFocusTo,
}) => (
  <SidePanel
    title={run === null ? "スキャン記録の追加" : run.tool}
    onClose={onClose}
    siblings={siblings}
    // 同じツールの記録が並ぶので、前後へ移ったときは実行日時も読み上げる
    itemLabel={run ? scanRunName(run) : undefined}
    returnFocusTo={returnFocusTo}
    pageTo={run ? domainPaths.scanRunDetail(domainId, run.id) : undefined}
    menu={
      run && (
        <ScanRunMenu
          // 別の記録へ移ったら、削除中の表示を前の記録に残さない
          key={run.id}
          domainId={domainId}
          run={run}
          readOnly={readOnly}
          onDeleted={onClose}
        />
      )
    }
  >
    <ScanRunContent
      domainId={domainId}
      run={run}
      readOnly={readOnly}
      onCreated={onCreated}
      onReload={onReload}
    />
  </SidePanel>
);

/** スキャン記録の削除の確認の本文（行のメニューと一括削除で同じ文にする） */
export const SCAN_RUN_DELETE_BODY = "添付したファイルも削除されます。";

/** 確認や操作の名前に出す記録の名前。同じツールの記録を見分けられるよう実行日時を添える */
export const scanRunName = (run: Pick<ScanRunResponse, "tool" | "executedAt">): string =>
  `${run.tool}（${formatDateTime(run.executedAt)}）`;

/**
 * 「…」メニューに入れるスキャン記録の削除。削除は記録の作成者と管理者だけができ、ほかの人には null を返す
 *
 * @example
 * const deleteAction = useDeleteScanRunAction(domainId, run, readOnly, () => navigate(domainPaths.scans(domainId)));
 * <PageHeader menuItems={deleteAction ? [deleteAction] : undefined} />
 */
export function useDeleteScanRunAction(
  domainId: number,
  run: ScanRunResponse | null,
  readOnly: boolean,
  onDeleted: () => void,
): RowAction | null {
  const { user } = useAuth();
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteScanRunMutation(domainId);
  if (!canDeleteRun(run, readOnly, user)) return null;
  return deleteAction({
    title: `スキャン記録「${scanRunName(run)}」を削除してもよろしいですか？`,
    body: SCAN_RUN_DELETE_BODY,
    irreversible: true,
    pending: deleteMutation.isPending,
    onConfirm: () => deleteMutation.mutate(run.id, { onSuccess: onDeleted }),
  });
}

/** パネルの見出しに置く、削除を入れた「…」メニュー。削除できない人には出さない */
const ScanRunMenu: React.FC<{
  domainId: number;
  run: ScanRunResponse;
  readOnly: boolean;
  onDeleted: () => void;
}> = ({ domainId, run, readOnly, onDeleted }) => {
  const action = useDeleteScanRunAction(domainId, run, readOnly, onDeleted);
  // ドメインの見出しの「その他の操作」と区別する
  return action && <RowActionsMenu label="スキャン記録の操作" items={[action]} />;
};

/** 記録を削除できるか。作成者と管理者が削除できる（サーバーの canDelete と同じ規則） */
export function canDeleteRun(
  run: ScanRunResponse | null,
  readOnly: boolean,
  user: { id: number; isAdmin: boolean } | null | undefined,
): run is ScanRunResponse {
  return run !== null && !readOnly && Boolean(user?.isAdmin || run.createdBy?.id === user?.id);
}

/** 作成者の表示、入力欄、ファイル。パネルと詳細画面で使う */
export const ScanRunContent: React.FC<
  Omit<ScanRunPanelProps, "onClose" | "onCreated" | "siblings" | "returnFocusTo"> & {
    /** 詳細画面は既存の記録だけを開くので渡さない */
    onCreated?: ScanRunPanelProps["onCreated"];
  }
> = ({ domainId, run, readOnly, onCreated, onReload }) => {
  const { user } = useAuth();
  // パネルを開いたら入力欄へフォーカスを移す。詳細画面と、前後の記録へ移った後は移さない
  const autoFocus = usePanelAutoFocus();
  return (
    <div className="flex flex-col gap-6">
      {run && (
        <p className="text-sm text-text-secondary">
          {run.createdBy?.username ?? "削除されたユーザー"} が {formatDateTime(run.createdAt)}{" "}
          に作成
        </p>
      )}
      <ScanRunForm
        // 別の記録を開いたら、入力を作り直す
        key={run?.id ?? "new"}
        domainId={domainId}
        run={run}
        readOnly={readOnly}
        onCreated={onCreated}
        onReload={onReload}
        autoFocus={autoFocus}
      />
      {run && (
        <ScanRunFiles
          // 別の記録を開いたら、上限超過の表示などを作り直す
          key={run.id}
          domainId={domainId}
          runId={run.id}
          files={run.files}
          canUpload={!readOnly}
          canDelete={canDeleteRun(run, readOnly, user)}
        />
      )}
    </div>
  );
};

const ScanRunForm: React.FC<{
  domainId: number;
  run: ScanRunResponse | null;
  readOnly: boolean;
  onCreated?: (run: ScanRunResponse) => void;
  onReload: () => Promise<ScanRunResponse | undefined>;
  autoFocus: boolean;
}> = ({ domainId, run, readOnly, onCreated, onReload, autoFocus }) => {
  const createMutation = useCreateScanRunMutation(domainId);
  const updateMutation = useUpdateScanRunMutation(domainId);
  const toolsQuery = useScanToolsQuery();
  const toolOptions = useMemo(() => toTextOptions(toolsQuery.data ?? []), [toolsQuery.data]);
  const formId = useId();

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ScanRunFormInput, unknown, ScanRunFormOutput>({
    resolver: zodResolver(scanRunFormSchema),
    mode: "onTouched",
    defaultValues: toFormValues(run),
  });
  useReportUnsavedChanges(isDirty);
  const saveResult = useSaveResultStatus(isDirty);

  const versionConflict = useVersionConflict({
    current: run,
    reload: onReload,
    applyLatest: (latest: ScanRunResponse) => {
      reset(toFormValues(latest));
      saveResult.clear();
    },
    subject: "スキャン記録",
  });

  const onSubmit = (formValues: ScanRunFormOutput) => {
    versionConflict.clearNotice();
    const values = toScanRunInput(formValues);
    if (run) {
      updateMutation.mutate(
        { id: run.id, params: { ...values, version: versionConflict.baseVersion ?? run.version } },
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
      createMutation.mutate(values, { onSuccess: onCreated });
    }
  };

  const pending = createMutation.isPending || updateMutation.isPending;

  return (
    <form id={formId} onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      {versionConflict.notice}
      <DisabledFieldset disabled={readOnly || pending}>
        <div className="flex flex-wrap gap-3">
          <Controller
            control={control}
            name="tool"
            render={({ field, fieldState }) => (
              <ComboboxField
                label="ツール"
                required
                // パネルは非モーダルで DOM の末尾に置くので、開いたら入力へ移る
                autoFocus={autoFocus && !readOnly}
                className="min-w-48 flex-1"
                ref={field.ref}
                freeText
                options={toolOptions}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />
          <TextField
            label="実行日時"
            required
            type="datetime-local"
            error={errors.executedAt?.message}
            {...register("executedAt")}
          />
        </div>
        <TextAreaField
          label="コマンド・設定"
          rows={3}
          inputClassName="font-mono text-xs"
          placeholder="nuclei -u https://example.com -severity medium,high"
          error={errors.command?.message}
          {...register("command")}
        />
        <ScanRunEndpointField
          control={control}
          domainId={domainId}
          savedEndpoints={run?.endpoints}
        />
        <MarkdownField control={control} name="note" label="メモ" minRows={4} />
      </DisabledFieldset>
      {!readOnly && (
        <PanelFooter status={run && saveResult.element}>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            icon={run ? ActionIcons.save : ActionIcons.create}
            pending={pending}
          >
            {run ? (versionConflict.overwriting ? "上書き保存" : "保存") : "スキャン記録を追加"}
          </Button>
        </PanelFooter>
      )}
    </form>
  );
};
