import type React from "react";
import { Navigate, useParams } from "react-router";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { PageSkeleton } from "../../../shared/components/skeleton";
import type { DraftSubmission } from "../../../shared/hooks/use-form-draft";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import type { PerspectiveParams } from "../api";
import { PerspectiveForm } from "../components/perspective-form";
import { usePerspectiveQuery, useUpdatePerspectiveMutation } from "../use-perspectives";

export const PerspectiveEditPage: React.FC = () => {
  const perspectiveId = Number(useParams<{ id: string }>().id);
  const { data: perspective, isLoading, error } = usePerspectiveQuery(perspectiveId);
  const updateMutation = useUpdatePerspectiveMutation();
  const draftKey = `perspective:${perspectiveId}`;
  const submitForm = useSubmitForm();

  if (isLoading) {
    return <PageSkeleton aside />;
  }
  if (error || !perspective) {
    return (
      <ErrorState
        error={error}
        notFoundMessage="診断観点が見つかりません。"
        back={{ to: "/perspectives", label: "診断観点に戻る" }}
      />
    );
  }

  // 削除済みの診断観点は復元するまで編集させない（詳細ページで削除済みと示す）
  if (perspective.deleted) {
    return <Navigate to={`/perspectives/${perspectiveId}`} replace />;
  }

  const handleSubmit = (params: PerspectiveParams, submission: DraftSubmission) =>
    submitForm({
      submission,
      save: () => updateMutation.mutateAsync({ id: perspectiveId, params }),
      destination: () => `/perspectives/${perspectiveId}`,
    });

  return (
    <div>
      <PageHeader
        title={`診断観点の編集: ${perspective.title}`}
        breadcrumbs={[
          { label: "診断観点", to: "/perspectives" },
          { label: perspective.title, to: `/perspectives/${perspectiveId}` },
          { label: "編集" },
        ]}
      />
      <PerspectiveForm
        // 別の診断観点へ移ったら入力も下書きも作り直す
        key={perspectiveId}
        initialData={perspective}
        onSubmit={handleSubmit}
        cancelTo={`/perspectives/${perspectiveId}`}
        draftKey={draftKey}
        isLoading={updateMutation.isPending}
        submitLabel="診断観点を保存"
      />
    </div>
  );
};
