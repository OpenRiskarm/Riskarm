import type React from "react";
import { PageHeader } from "../../../shared/components/page-header";
import type { DraftSubmission } from "../../../shared/hooks/use-form-draft";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import { TemplateForm } from "../components/template-form";
import { useCreateTemplateMutation } from "../use-templates";

const TEMPLATE_DRAFT_KEY = "template:new";

export const TemplateAddPage: React.FC = () => {
  const createMutation = useCreateTemplateMutation();
  const submitForm = useSubmitForm();

  const handleSubmit = (
    formData: Parameters<typeof createMutation.mutate>[0],
    submission: DraftSubmission,
  ) =>
    submitForm({
      submission,
      save: () => createMutation.mutateAsync(formData),
      destination: (created) => `/templates/${created.id}`,
    });

  return (
    <div>
      <PageHeader
        title="テンプレートの作成"
        breadcrumbs={[{ label: "テンプレート", to: "/templates" }, { label: "テンプレートの作成" }]}
      />

      <TemplateForm
        onSubmit={handleSubmit}
        isLoading={createMutation.isPending}
        submitLabel="テンプレートを作成"
        cancelTo="/templates"
        draftKey={TEMPLATE_DRAFT_KEY}
      />
    </div>
  );
};
