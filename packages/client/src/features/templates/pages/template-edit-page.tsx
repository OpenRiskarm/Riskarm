import type { TemplateRevisionSnapshot } from "@riskarm/shared";
import type React from "react";
import { Navigate, useParams } from "react-router";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { useRevisionToRestore } from "../../../shared/components/revision-history/revision-restore";
import { PageSkeleton } from "../../../shared/components/skeleton";
import type { DraftSubmission } from "../../../shared/hooks/use-form-draft";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import { TemplateForm } from "../components/template-form";
import { useTemplateQuery, useUpdateTemplateMutation } from "../use-templates";

export const TemplateEditPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const templateId = Number(id);

  const { data: template, isLoading, error } = useTemplateQuery(templateId);
  const updateMutation = useUpdateTemplateMutation();
  const submitForm = useSubmitForm();
  const revision = useRevisionToRestore<TemplateRevisionSnapshot>(
    `/api/templates/${templateId}`,
    `/templates/${templateId}/history`,
  );

  if (isLoading || revision.loading) {
    return <PageSkeleton aside />;
  }

  if (error || !template) {
    return (
      <ErrorState
        error={error}
        notFoundMessage="テンプレートが見つかりません。"
        back={{ to: "/templates", label: "テンプレートに戻る" }}
      />
    );
  }
  if (revision.failure) return revision.failure;
  // 削除済みのテンプレートは復元するまで編集させない（詳細ページで削除済みと示す）
  if (template.deleted) {
    return <Navigate to={`/templates/${templateId}`} replace />;
  }

  const handleSubmit = (
    formData: Parameters<typeof updateMutation.mutate>[0]["params"],
    submission: DraftSubmission,
  ) =>
    submitForm({
      submission,
      save: () => updateMutation.mutateAsync({ id: templateId, params: formData }),
      destination: () => `/templates/${templateId}`,
    });

  return (
    <div>
      <PageHeader
        title={`テンプレートの編集: ${template.title}`}
        breadcrumbs={[
          { label: "テンプレート", to: "/templates" },
          { label: template.title, to: `/templates/${templateId}` },
          { label: "編集" },
        ]}
        notice={revision.notice}
      />

      <TemplateForm
        // 別のテンプレートへ移ったら入力も下書きも作り直す
        key={templateId}
        initialData={template}
        onSubmit={handleSubmit}
        draftKey={`template:${templateId}`}
        restored={revision.restored?.snapshot}
        onRestoredReplaced={revision.clear}
        isLoading={updateMutation.isPending}
        submitLabel="テンプレートを保存"
        cancelTo={`/templates/${templateId}`}
      />
    </div>
  );
};
