import type React from "react";
import { PageHeader } from "../../../shared/components/page-header";
import type { DraftSubmission } from "../../../shared/hooks/use-form-draft";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import type { PerspectiveParams } from "../api";
import { PerspectiveForm } from "../components/perspective-form";
import { useCreatePerspectiveMutation } from "../use-perspectives";

const DRAFT_KEY = "perspective:new";

export const PerspectiveAddPage: React.FC = () => {
  const createMutation = useCreatePerspectiveMutation();
  const submitForm = useSubmitForm();

  const handleSubmit = (params: PerspectiveParams, submission: DraftSubmission) =>
    submitForm({
      submission,
      save: () => createMutation.mutateAsync(params),
      destination: (created) => `/perspectives/${created.id}`,
    });

  return (
    <div>
      <PageHeader
        title="診断観点の作成"
        breadcrumbs={[{ label: "診断観点", to: "/perspectives" }, { label: "診断観点の作成" }]}
      />
      <PerspectiveForm
        onSubmit={handleSubmit}
        isLoading={createMutation.isPending}
        submitLabel="診断観点を作成"
        cancelTo="/perspectives"
        draftKey={DRAFT_KEY}
      />
    </div>
  );
};
