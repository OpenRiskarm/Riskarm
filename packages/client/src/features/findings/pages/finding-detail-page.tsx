import type React from "react";
import { useNavigate, useParams } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, ButtonLink } from "../../../shared/components/button";
import { useConfirm } from "../../../shared/components/confirm-dialog";
import { DetailSection } from "../../../shared/components/detail-section";
import { ErrorState } from "../../../shared/components/error-state";
import { FindingContentSections } from "../../../shared/components/finding-content/content-sections";
import { useFindingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import {
  canEditFinding,
  FindingLocationList,
} from "../../../shared/components/finding-content/finding-overview";
import { FindingRefScope } from "../../../shared/components/finding-content/finding-ref-scope";
import { PageHeader } from "../../../shared/components/page-header";
import { PageSkeleton } from "../../../shared/components/skeleton";
import {
  asideColumnClass,
  errorBoxClass,
  mainWithAsideClass,
} from "../../../shared/components/styles";
import { domainBreadcrumbs, domainPaths } from "../../../shared/domain-outlet";
import { formatDateTime } from "../../../shared/utils/date";
import { useAuth } from "../../auth/auth-context";
import { FindingFlowLinks, SavedFindingLinksSection } from "../components/finding-links-section";
import { FindingMetaFields } from "../components/finding-meta-fields";
import { useDeleteFindingAction } from "../use-delete-finding-action";
import { useFindingQuery, useIsDeletingFinding, useRestoreFindingMutation } from "../use-findings";

export const FindingDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const findingId = Number.parseInt(id || "", 10);
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();
  const confirm = useConfirm();

  const { data: finding, isLoading, error } = useFindingQuery(findingId);

  const restoreMutation = useRestoreFindingMutation();
  const isDeleting = useIsDeletingFinding(findingId);
  const displayTitle = useFindingDisplayTitle();

  const isSubmitting = restoreMutation.isPending || isDeleting;
  const deleteAction = useDeleteFindingAction(
    finding ?? { id: findingId, title: "" },
    () => navigate(finding ? domainPaths.findings(finding.domainId) : "/findings"),
    { leavesPage: true },
  );

  if (isLoading) {
    return <PageSkeleton aside actions />;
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

  const handleRestore = async () => {
    const confirmed = await confirm({
      title: `Finding「${finding.title}」を復元してもよろしいですか？`,
      confirmLabel: "復元",
      icon: ActionIcons.restore,
    });
    if (confirmed) restoreMutation.mutate(finding.id);
  };

  return (
    <div>
      <PageHeader
        title={displayTitle(finding)}
        breadcrumbs={domainBreadcrumbs(
          { id: finding.domainId, name: finding.domain?.name },
          "findings",
          { label: displayTitle(finding) },
        )}
        actions={
          <>
            {canEditFinding(finding, currentUser) && (
              <ButtonLink
                to={`/findings/${finding.id}/edit`}
                variant="secondary"
                icon={ActionIcons.edit}
              >
                編集
              </ButtonLink>
            )}
            {!finding.deleted && (
              <ButtonLink
                to={`/findings/${finding.id}/report`}
                variant="secondary"
                icon={ActionIcons.preview}
              >
                報告書のプレビュー
              </ButtonLink>
            )}
            {currentUser?.isAdmin && finding.deleted && (
              <Button
                variant="success"
                icon={ActionIcons.restore}
                onClick={handleRestore}
                disabled={isSubmitting && !restoreMutation.isPending}
                pending={restoreMutation.isPending}
              >
                復元
              </Button>
            )}
          </>
        }
        menuItems={[
          { label: "更新履歴", icon: ActionIcons.history, to: `/findings/${finding.id}/history` },
          ...(!finding.deleted && deleteAction
            ? [{ ...deleteAction, disabled: isSubmitting }]
            : []),
        ]}
      />

      {finding.deleted && (
        <p role="status" className={`${errorBoxClass} mb-6`}>
          <strong>このFindingは削除されています</strong>
          {finding.deletedAt && (
            <span className="ml-2 text-sm">({formatDateTime(finding.deletedAt)} に削除)</span>
          )}
        </p>
      )}

      {/* 本文と、進み具合や担当などの情報を横に並べる */}
      <div className={mainWithAsideClass}>
        <article className="flex min-w-0 flex-col gap-8">
          <FindingRefScope domainId={finding.domainId}>
            <FindingContentSections content={finding}>
              <DetailSection title="発生箇所">
                <FindingLocationList locations={finding.locations} />
              </DetailSection>
              {finding.flows.length > 0 && (
                <DetailSection title="遷移フロー">
                  <FindingFlowLinks domainId={finding.domainId} flows={finding.flows} />
                </DetailSection>
              )}
              <DetailSection title="関連する診断項目・認可">
                <SavedFindingLinksSection finding={finding} />
              </DetailSection>
            </FindingContentSections>
          </FindingRefScope>
        </article>

        <aside aria-label="Findingの情報" className={`${asideColumnClass} gap-6`}>
          <FindingMetaFields finding={finding} disabled={isSubmitting} />
          <p className="border-t border-border pt-3 text-xs text-text-secondary">
            作成: {formatDateTime(finding.createdAt)}
            <br />
            更新: {formatDateTime(finding.updatedAt)} / v{finding.version}
          </p>
        </aside>
      </div>
    </div>
  );
};
