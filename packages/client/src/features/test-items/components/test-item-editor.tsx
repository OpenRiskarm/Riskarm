import {
  endpointLabel,
  TEST_RESULT_LABELS,
  type TestItemDetailResponse,
  TestResult,
} from "@riskarm/shared";
import type React from "react";
import { useEffect, useId } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, ButtonLink } from "../../../shared/components/button";
import { ComboboxField } from "../../../shared/components/combobox-field";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { FindingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import { FindingRiskBadge } from "../../../shared/components/finding-content/risk-badge";
import { DraftRestoreBanner, DraftSavedStatus } from "../../../shared/components/form-draft-notice";
import { FormFooter } from "../../../shared/components/form-section";
import { MarkdownField } from "../../../shared/components/markdown-editor/markdown-field";
import { useUploadingState } from "../../../shared/components/markdown-editor/use-uploading-state";
import { MarkdownViewer } from "../../../shared/components/markdown-viewer";
import {
  FieldWithSaveStatus,
  useSaveResultStatus,
  useSaveStatus,
} from "../../../shared/components/save-status";
import { SectionContent, SectionHeading } from "../../../shared/components/section-heading";
import { SegmentedControl } from "../../../shared/components/segmented-control";
import { errorBoxClass, labelClass, linkClass } from "../../../shared/components/styles";
import { toast } from "../../../shared/components/toast";
import { useVersionConflict } from "../../../shared/components/version-conflict";
import { domainPaths } from "../../../shared/domain-outlet";
import { useFormDraft } from "../../../shared/hooks/use-form-draft";
import { assigneeIdOf, assigneeOptions, assigneeValue } from "../../users/assignee-options";
import { useUserOptionsQuery } from "../../users/use-users";
import { fetchTestItemApi } from "../api";
import { useUpdateTestItemMutation } from "../use-test-items";
import { PROGRESS_OPTIONS, RESULT_OPTIONS } from "./test-status";

/** Finding の作成画面を、診断観点の既定テンプレートとこの診断項目の紐づけを入れた状態で開く */
export function findingDraftPath(item: TestItemDetailResponse): string {
  const params = new URLSearchParams({ testItemId: String(item.id) });
  if (item.perspective.defaultTemplateId !== null) {
    params.set("templateId", String(item.perspective.defaultTemplateId));
  }
  return domainPaths.findingAdd(item.domainId, params);
}

interface TestItemEditorProps {
  item: TestItemDetailResponse;
  /** 呼び出し側が値を変えさせないときに指定する。削除済みの項目などは項目の値から判断する */
  readOnly?: boolean;
}

/**
 * 診断項目の進捗・結果・担当・メモの入力。パネルと詳細画面で共通。
 * 進捗・結果・担当は選んだ時点で保存し、メモは保存ボタンで送る。
 */
export const TestItemEditor: React.FC<TestItemEditorProps> = ({
  item,
  readOnly: locked = false,
}) => {
  // 削除済みの項目・対象（エンドポイントか遷移フロー）・ドメインは、一般ユーザーの更新をサーバーが受け付けない
  const targetDeleted = (item.endpoint ?? item.flow)?.deleted ?? true;
  const readOnly = locked || item.deleted || targetDeleted || item.domain.deleted;
  const mutation = useUpdateTestItemMutation(item.domainId);
  const users = useUserOptionsQuery();
  const userOptions = assigneeOptions(users.data ?? []);
  const progressStatus = useSaveStatus();
  const resultStatus = useSaveStatus();
  const assigneeStatus = useSaveStatus();
  const findingBlockedReason = readOnly
    ? "削除されているため作成できません"
    : item.result !== TestResult.VULNERABLE
      ? `結果が「${TEST_RESULT_LABELS.VULNERABLE}」のときに作成できます`
      : undefined;

  return (
    <div className="flex flex-col gap-4">
      <RemovedNotice item={item} />
      {item.endpoint ? (
        <p className="font-mono text-sm break-all text-text-primary">
          {endpointLabel(item.endpoint)}
        </p>
      ) : (
        item.flow && (
          // 確かめる手順は遷移フローのステップにあるので、遷移フローのパネルを開けるようにする
          <p className="text-sm break-all">
            <Link
              to={`${domainPaths.flows(item.domainId)}?flow=${item.flow.id}`}
              className={linkClass}
            >
              {item.flow.name}
            </Link>
          </p>
        )
      )}
      {/* 失敗したときに値を戻す処理と通知は useUpdateTestItemMutation と MutationCache が行う */}
      <div className="flex items-end gap-2">
        <SegmentedControl
          label="進捗"
          options={PROGRESS_OPTIONS}
          value={item.progress}
          disabled={readOnly}
          onChange={(progress) =>
            mutation.mutate(
              { id: item.id, patch: { progress } },
              { onSuccess: progressStatus.markSaved },
            )
          }
        />
        <span className="flex h-8 items-center">{progressStatus.element}</span>
      </div>
      <div className="flex items-end gap-2">
        <SegmentedControl
          label="結果"
          options={RESULT_OPTIONS}
          value={item.result}
          disabled={readOnly}
          onChange={(result) =>
            mutation.mutate(
              { id: item.id, patch: { result } },
              { onSuccess: resultStatus.markSaved },
            )
          }
        />
        <span className="flex h-8 items-center">{resultStatus.element}</span>
      </div>
      <FieldWithSaveStatus status={assigneeStatus.element}>
        <ComboboxField
          label="担当者"
          options={userOptions}
          value={assigneeValue(item.assigneeUserId)}
          disabled={readOnly}
          onChange={(value) =>
            mutation.mutate(
              { id: item.id, patch: { assigneeUserId: assigneeIdOf(value) } },
              { onSuccess: assigneeStatus.markSaved },
            )
          }
        />
      </FieldWithSaveStatus>
      <FindingDraftAction item={item} blockedReason={findingBlockedReason} />
      <RelatedFindings findings={item.relatedFindings} />
      {readOnly ? (
        <section>
          <SectionHeading className={labelClass}>メモ</SectionHeading>
          <SectionContent>
            <MarkdownViewer content={item.note} />
          </SectionContent>
        </section>
      ) : (
        <NoteForm key={item.id} item={item} />
      )}
    </div>
  );
};

/** 押せない理由はツールチップに出し、読み上げではボタンの説明として常に読む */
const FindingDraftAction: React.FC<{
  item: TestItemDetailResponse;
  blockedReason: string | undefined;
}> = ({ item, blockedReason }) => {
  const reasonId = useId();
  if (blockedReason === undefined) {
    return (
      <ButtonLink to={findingDraftPath(item)} icon={ActionIcons.create} className="self-start">
        Findingを作成
      </ButtonLink>
    );
  }
  return (
    <div className="self-start">
      <Button icon={ActionIcons.create} disabledReason={blockedReason} aria-describedby={reasonId}>
        Findingを作成
      </Button>
      <span id={reasonId} className="sr-only">
        {blockedReason}
      </span>
    </div>
  );
};

/** 削除済みのため値を変えられない理由。パネルと詳細画面で共通 */
const RemovedNotice: React.FC<{ item: TestItemDetailResponse }> = ({ item }) => {
  const message = item.domain.deleted
    ? "このドメインは削除されています"
    : item.endpoint?.deleted
      ? "このエンドポイントは削除されています"
      : item.flow?.deleted
        ? "この遷移フローは削除されています"
        : item.deleted
          ? "この診断項目は削除されています"
          : null;
  return message === null ? null : (
    <p role="status" className={errorBoxClass}>
      <strong>{message}</strong>
    </p>
  );
};

const RelatedFindings: React.FC<{ findings: TestItemDetailResponse["relatedFindings"] }> = ({
  findings,
}) =>
  findings.length === 0 ? null : (
    <section>
      <SectionHeading className={labelClass}>関連するFinding</SectionHeading>
      <ul className="flex flex-col gap-1 text-sm">
        {findings.map((finding) => (
          <li key={finding.id} className="flex items-center gap-2">
            <FindingRiskBadge item={finding} />
            <Link to={`/findings/${finding.id}`} className={linkClass}>
              <FindingDisplayTitle finding={finding} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );

const NOTE_CONFLICT_MESSAGES = {
  conflict:
    "他のユーザーが先にメモを更新しました。入力はそのままです。もう一度保存すると、あなたの入力で上書きします。",
  reloadFailed: "他のユーザーが先にメモを更新しましたが、最新のバージョンを取得できませんでした",
};

/** メモは version が一致したときだけ保存する。競合しても入力は消さない */
const NoteForm: React.FC<{ item: TestItemDetailResponse }> = ({ item }) => {
  const mutation = useUpdateTestItemMutation(item.domainId);
  const { onUploadingChange, saveBlockedReason } = useUploadingState();
  // version はフォームの値に持ち、下書きを復元したときは下書きの元のバージョンで送る（競合を検出できる）
  const form = useForm<{ note: string; version: number }>({
    defaultValues: { note: item.note, version: item.version },
  });
  const draftKey = `test-item-note:${item.id}`;
  const draft = useFormDraft({ draftKey, form, serverVersion: item.version });
  const saveResult = useSaveResultStatus(form.formState.isDirty);
  // 送る version は下書きの復元でも変わるので、フォームの値に持つ（この hook の baseVersion は使わない）
  const versionConflict = useVersionConflict<{ note: string; version: number }>({
    current: item,
    // 同じ項目の後の更新が残っているとキャッシュは取り直されないので、ここで直接取る。
    // 入力は残し、送るバージョンだけを最新にする
    reload: async () => {
      const latest = await fetchTestItemApi(item.id);
      form.setValue("version", latest.version);
      return latest;
    },
    applyLatest: (latest) => {
      form.reset({ note: latest.note, version: latest.version });
      // 読み込んだのは他のユーザーの内容のこともあるので、前に自分が保存した時刻は出さない
      saveResult.clear();
    },
    subject: `診断項目（ID: ${item.id}）`,
    // 保存の応答はパネルを閉じた後に届くことがある。そのときは画面の代わりに通知で知らせる
    onConflictAfterUnmount: () =>
      toast.error("メモは保存されていません。入力は下書きに残っています"),
    messages: NOTE_CONFLICT_MESSAGES,
  });

  // 閉じている間に保存が終わってバージョンが進んだら、手を付けていないフォームを最新の内容にする
  // （古いバージョンのまま保存すると、自分の更新なのに競合になる）。
  // 他のユーザーの内容になることもあるので、前に自分が保存した時刻は出さない
  const hasPendingDraft = draft.pending !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: サーバーの内容が変わったときだけ確かめる
  useEffect(() => {
    // formState.isDirty は描画中に読んだときだけ追跡されるので、既定値と直接比べる
    const edited = form.getValues("note") !== form.formState.defaultValues?.note;
    if (edited || hasPendingDraft) return;
    if (form.getValues("version") === item.version) return;
    form.reset({ note: item.note, version: item.version });
    saveResult.clear();
  }, [item.version, item.note, hasPendingDraft]);

  // mutate のコールバックはアンマウント後に呼ばれないので、応答は mutateAsync の Promise で受ける。
  // パネルを閉じた後に保存が終わっても、下書きを消す（保存中は入力不可なので、送った内容がそのまま保存される）
  const onSubmit = form.handleSubmit(async ({ note, version }) => {
    versionConflict.clearNotice();
    const submission = draft.beginSubmission();
    let saved: Awaited<ReturnType<typeof mutation.mutateAsync>>;
    try {
      saved = await mutation.mutateAsync({ id: item.id, patch: { note, version } });
    } catch (error) {
      // 通知と記録は MutationCache が行う。ここでは競合の表示だけを受け持つ
      await versionConflict.showConflict(error);
      return;
    }
    submission.clear();
    versionConflict.adopt(saved);
    saveResult.markSaved();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <DisabledFieldset disabled={mutation.isPending}>
        <DraftRestoreBanner
          pending={draft.pending}
          parentGap={3}
          onRestore={draft.restore}
          onDiscard={draft.discard}
        />
        {versionConflict.notice}
        <MarkdownField
          control={form.control}
          name="note"
          label="メモ"
          minRows={6}
          onUploadingChange={onUploadingChange}
        />
      </DisabledFieldset>
      {/* パネルと詳細画面の両方で使うので、エディタのすぐ下に置く */}
      <FormFooter sticky={false} status={saveResult.element}>
        <DraftSavedStatus savedAt={draft.savedAt} />
        <Button
          type="submit"
          variant="primary"
          icon={ActionIcons.save}
          pending={mutation.isPending}
          disabledReason={saveBlockedReason}
        >
          {versionConflict.notice ? "上書き保存" : "メモを保存"}
        </Button>
      </FormFooter>
    </form>
  );
};
