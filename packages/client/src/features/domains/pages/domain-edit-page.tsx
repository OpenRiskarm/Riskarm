import type { DomainRevisionSnapshot } from "@riskarm/shared";
import type React from "react";
import { useParams } from "react-router";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { useRevisionToRestore } from "../../../shared/components/revision-history/revision-restore";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { domainBreadcrumbs, domainPaths } from "../../../shared/domain-outlet";
import { useSubmitForm } from "../../../shared/hooks/use-submit-form";
import { DomainForm } from "../components/domain-form";
import { useDomainQuery, useUpdateDomainMutation } from "../use-domains";

export const DomainEditPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const domainId = Number.parseInt(id || "", 10);
  const submitForm = useSubmitForm();

  const { data: domain, isLoading, error } = useDomainQuery(domainId);
  const updateMutation = useUpdateDomainMutation(domainId);
  const revision = useRevisionToRestore<DomainRevisionSnapshot>(
    `/api/domains/${domainId}`,
    domainPaths.history(domainId),
  );

  if (isLoading || revision.loading) {
    return <PageSkeleton />;
  }

  if (error || !domain) {
    return (
      <ErrorState
        error={error}
        notFoundMessage="ドメインが見つかりません。"
        back={{ to: "/domains", label: "ドメインに戻る" }}
      />
    );
  }
  if (revision.failure) return revision.failure;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="ドメインの編集"
        breadcrumbs={domainBreadcrumbs(domain, null, { label: "編集" })}
        notice={revision.notice}
      />
      <DomainForm
        // 別のドメインへ移ったら入力も下書きも作り直す
        key={domain.id}
        initialData={domain}
        onSubmit={(params, submission) =>
          submitForm({
            submission,
            save: () => updateMutation.mutateAsync(params),
            destination: () => domainPaths.overview(domainId),
          })
        }
        isLoading={updateMutation.isPending}
        submitLabel="ドメインを保存"
        cancelTo={domainPaths.overview(domainId)}
        draftKey={`domain:${domainId}`}
        restored={revision.restored?.snapshot}
        onRestoredReplaced={revision.clear}
      />
    </div>
  );
};
