import type { FindingRevisionSnapshot } from "@riskarm/shared";
import type React from "react";
import { useMemo, useRef, useState } from "react";
import { useParams } from "react-router";
import { ApiError } from "../../../shared/api/client";
import { describeError } from "../../../shared/api/query-client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import { useConfirm } from "../../../shared/components/confirm-dialog";
import { ErrorState } from "../../../shared/components/error-state";
import { useFindingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import { canEditFinding } from "../../../shared/components/finding-content/finding-overview";
import { PageHeader } from "../../../shared/components/page-header";
import { useRevisionToRestore } from "../../../shared/components/revision-history/revision-restore";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { errorBoxClass } from "../../../shared/components/styles";
import { toast } from "../../../shared/components/toast";
import { domainBreadcrumbs } from "../../../shared/domain-outlet";
import { useClearFormDraft } from "../../../shared/hooks/use-form-draft";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import { useAuth } from "../../auth/auth-context";
import type { Finding } from "../api";
import {
  FindingForm,
  type FindingFormHandle,
  type FindingFormProps,
  type RestoredFindingContent,
} from "../components/finding-form";
import { CollapsedProgressSummary, FindingMetaFields } from "../components/finding-meta-fields";
import { REJECTED_AFTER_LEAVING, rejectedTestItemIds } from "../finding-links";
import { useFindingQuery, useUpdateFindingMutation } from "../use-findings";

export const FindingEditPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const findingId = Number.parseInt(id || "", 10);
  const { user: currentUser } = useAuth();
  const confirm = useConfirm();
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [currentVersion, setCurrentVersion] = useState<number>(0);
  const [formKey, setFormKey] = useState<number>(0);
  const formRef = useRef<FindingFormHandle>(null);
  // 進捗・担当者・レビュアーの保存中にフォームを送ると、同じバージョンの要求が2つになり、後の方が競合する
  const [savingMeta, setSavingMeta] = useState(false);

  const { data: finding, isLoading, error, refetch } = useFindingQuery(findingId);
  const updateMutation = useUpdateFindingMutation(findingId);
  const draftKey = `finding:${findingId}`;
  const clearDraft = useClearFormDraft();
  const submitForm = useSubmitForm();
  const displayTitle = useFindingDisplayTitle();
  const revision = useRevisionToRestore<FindingRevisionSnapshot>(
    `/api/findings/${findingId}`,
    `/findings/${findingId}/history`,
  );
  const restored = useMemo<RestoredFindingContent | undefined>(
    () => revision.restored?.snapshot,
    [revision.restored],
  );

  if (isLoading || revision.loading) {
    return <PageSkeleton aside />;
  }

  if (error || !finding) {
    return (
      <ErrorState
        error={error}
        notFoundMessage="Findingが見つかりません。"
        back={{ to: "/findings", label: "Findingに戻る" }}
      />
    );
  }

  if (!canEditFinding(finding, currentUser)) {
    return (
      <div className="flex flex-col gap-4">
        <p className={errorBoxClass}>
          {finding.deleted
            ? "削除されたFindingは編集できません"
            : "このFindingの編集権限がありません"}
        </p>
        <ButtonLink
          to={`/findings/${finding.id}`}
          className="self-start"
          variant="secondary"
          size="sm"
          outline
          icon={ActionIcons.back}
        >
          Findingの詳細に戻る
        </ButtonLink>
      </div>
    );
  }
  if (revision.failure) return revision.failure;

  // 最新のバージョンで上書きできるようにして、上書きか読み込み直しを選ばせる
  const markConflict = (latest: Finding | undefined) => {
    if (latest?.version) setCurrentVersion(latest.version);
    setConflictError(
      "他のユーザーが先に更新しました。入力はそのままです。「Findingを保存」で上書きし、「最新データを読み込む」でサーバーの最新の内容に置き換えます。",
    );
    toast.error("更新が競合しました。内容を確認してください。");
  };

  const showConflict = async () => markConflict((await refetch()).data);

  // 進捗・担当者・レビュアーの変更の競合。取り直し終えた時点で未編集なら、上書きするものが無いので
  // 最新の内容に置き換える。残っている下書きは消さず、読み込み直した内容と比べて復元するか選べるようにする。
  // 取り直しの間は FindingMetaFields が保存中として扱い、フォームの入力を止めている
  const handleMetaConflict = async () => {
    const latest = await refetch();
    if (formRef.current?.isDirty()) {
      markConflict(latest.data);
      return;
    }
    if (!latest.data) {
      console.error("最新のFindingを取得できませんでした", latest.error);
      toast.error("最新データの取得に失敗しました", { description: describeError(latest.error) });
      return;
    }
    setCurrentVersion(0);
    setConflictError(null);
    revision.clear();
    formRef.current?.reload(latest.data);
    toast.info("他のユーザーが先に更新したため、最新のFindingを読み込みました");
  };

  // フォームが送るバージョンと同じバージョンで送る。競合の後に上書きするときだけ取り直した最新のバージョンを使う
  const formVersion = () =>
    currentVersion || (formRef.current?.getBaseVersion() ?? finding.version);

  const handleMetaUpdated = (updated: Finding, sentVersion: number) => {
    // 上書きのバージョンで送ったときは、上書きのバージョンを進める。それ以外は入力の元のバージョンを進める
    // （下書きを復元すると元のバージョンは下書きのバージョンに戻り、他の人の更新との競合を検知できる）
    if (currentVersion) setCurrentVersion(updated.version);
    formRef.current?.rebaseDraft(sentVersion, updated.version);
  };

  const handleSubmit: FindingFormProps["onSubmit"] = (formData, submission) => {
    setConflictError(null);
    return submitForm({
      submission,
      // フォームに表示している内容のバージョンで送る。競合の後に上書きするときと、
      // 進捗・担当者・レビュアーを変えた後は、その後のバージョンを使う
      save: () =>
        updateMutation.mutateAsync({
          ...formData,
          version: formVersion(),
        }),
      destination: () => `/findings/${finding.id}`,
      onError: async (err, { mounted }) => {
        // 競合以外の失敗の通知とログは MutationCache が出す
        const rejected = rejectedTestItemIds(err);
        if (rejected) {
          if (mounted) formRef.current?.rejectTestItems(rejected);
          else toast.error(REJECTED_AFTER_LEAVING);
          return;
        }
        if (!(err instanceof ApiError && err.status === 409)) return;
        if (!mounted) {
          toast.error("更新が競合したため保存されていません。入力は下書きに残っています");
          return;
        }
        await showConflict();
      },
    });
  };

  const handleResolveConflict = async () => {
    const confirmed = await confirm({
      title: "最新データを読み込みますか？",
      body: "入力中の変更は破棄されます。",
      confirmLabel: "読み込む",
      danger: true,
    });
    if (!confirmed) return;

    const latest = await refetch();
    if (latest.data) {
      setCurrentVersion(latest.data.version);
      // 入力は破棄する操作なので、下書きとして復元を促さない
      clearDraft(draftKey);
      // 作り直したフォームに、読み込んだバージョンの内容をもう一度入れない
      revision.clear();
      setFormKey((prev) => prev + 1);
      setConflictError(null);
      toast.info("最新のFindingを読み込みました");
    } else {
      console.error("最新のFindingを取得できませんでした", latest.error);
      toast.error("最新データの取得に失敗しました", { description: describeError(latest.error) });
    }
  };

  return (
    <div>
      <PageHeader
        title={`Findingの編集: ${displayTitle(finding)}`}
        breadcrumbs={domainBreadcrumbs(
          { id: finding.domainId, name: finding.domain?.name },
          "findings",
          { label: displayTitle(finding), to: `/findings/${finding.id}` },
          { label: "編集" },
        )}
        notice={revision.notice}
      />
      <FindingForm
        key={`${finding.id}-${formKey}`}
        handleRef={formRef}
        domainId={finding.domainId}
        initialData={finding}
        onSubmit={handleSubmit}
        isLoading={updateMutation.isPending || savingMeta}
        conflictError={conflictError}
        cancelTo={`/findings/${finding.id}`}
        onResolveConflict={handleResolveConflict}
        draftKey={draftKey}
        restored={restored}
        onRestoredReplaced={revision.clear}
        submitLabel="Findingを保存"
        collapsedAsideSummary={<CollapsedProgressSummary status={finding.status} />}
        aside={({ dirty }) => (
          <FindingMetaFields
            finding={finding}
            inForm
            // 進捗は保存済みの内容に対して動かす（レビューの依頼で未保存の入力が渡らない）
            progressDisabledReason={dirty ? "保存してから進めてください" : undefined}
            getVersion={formVersion}
            onUpdated={handleMetaUpdated}
            onConflict={handleMetaConflict}
            onBusyChange={setSavingMeta}
            disabled={updateMutation.isPending}
          />
        )}
      />
    </div>
  );
};
