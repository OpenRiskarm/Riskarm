import type React from "react";
import { PageHeader } from "../../../shared/components/page-header";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import { DomainForm } from "../components/domain-form";
import { useCreateDomainMutation } from "../use-domains";

const DRAFT_KEY = "domain:new";

export const DomainAddPage: React.FC = () => {
  const createMutation = useCreateDomainMutation();
  const submitForm = useSubmitForm();

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="ドメインの追加"
        breadcrumbs={[{ label: "ドメイン", to: "/domains" }, { label: "ドメインの追加" }]}
      />
      <DomainForm
        onSubmit={(params, submission) =>
          submitForm({
            submission,
            save: () => createMutation.mutateAsync(params),
            destination: () => "/domains",
          })
        }
        isLoading={createMutation.isPending}
        submitLabel="ドメインを追加"
        cancelTo="/domains"
        draftKey={DRAFT_KEY}
      />
    </div>
  );
};
