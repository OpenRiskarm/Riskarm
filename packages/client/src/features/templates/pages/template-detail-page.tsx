import { templateDisplayTitle } from "@riskarm/shared";
import type React from "react";
import { useNavigate, useParams } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import { emptyValue } from "../../../shared/components/detail-section";
import { ErrorState } from "../../../shared/components/error-state";
import { FindingContentSections } from "../../../shared/components/finding-content/content-sections";
import { FindingRiskTerms } from "../../../shared/components/finding-content/finding-overview";
import { PageHeader } from "../../../shared/components/page-header";
import { PageSkeleton } from "../../../shared/components/skeleton";
import {
  asideColumnClass,
  errorBoxClass,
  mainWithAsideClass,
  metaListClass,
  metaTermClass,
} from "../../../shared/components/styles";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { formatDateTime } from "../../../shared/utils/date";
import { AttributeBadges } from "../../attributes/components/attribute-fields";
import { useAuth } from "../../auth/auth-context";
import { useDeleteTemplateMutation, useTemplateQuery } from "../use-templates";

export const TemplateDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const templateId = Number(id);
  const navigate = useNavigate();
  const { user } = useAuth();
  const deleteAction = useConfirmDeleteAction();

  const { data: template, isLoading, error } = useTemplateQuery(templateId);
  const deleteMutation = useDeleteTemplateMutation({ leavesPage: true });

  if (isLoading) {
    return <PageSkeleton aside actions />;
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

  return (
    <div>
      <PageHeader
        title={templateDisplayTitle(template)}
        breadcrumbs={[{ label: "テンプレート", to: "/templates" }, { label: template.title }]}
        actions={
          // 削除済みのテンプレートは管理者でも復元するまで編集させない
          !template.deleted && (
            <ButtonLink
              to={`/templates/${template.id}/edit`}
              variant="secondary"
              icon={ActionIcons.edit}
            >
              編集
            </ButtonLink>
          )
        }
        menuItems={[
          { label: "更新履歴", icon: ActionIcons.history, to: `/templates/${template.id}/history` },
          ...(!template.deleted && user?.isAdmin
            ? [
                deleteAction({
                  title: `テンプレート「${template.title}」を削除してもよろしいですか？`,
                  pending: deleteMutation.isPending,
                  onConfirm: () =>
                    deleteMutation.mutate(template.id, { onSuccess: () => navigate("/templates") }),
                }),
              ]
            : []),
        ]}
      />

      {template.deleted && (
        <p role="status" className={`${errorBoxClass} mb-4`}>
          <strong>このテンプレートは削除されています</strong>
          {template.deletedAt && (
            <span className="ml-2 text-sm">({formatDateTime(template.deletedAt)} に削除)</span>
          )}
        </p>
      )}

      {/* Finding の詳細画面と同じく、本文の横に評価をまとめる */}
      <div className={mainWithAsideClass}>
        <article className="flex min-w-0 flex-col gap-8">
          <FindingContentSections content={template} />
        </article>

        <aside aria-label="テンプレートの情報" className={`${asideColumnClass} gap-6`}>
          <dl className={metaListClass}>
            <FindingRiskTerms finding={template} />
            <dt className={metaTermClass}>分類</dt>
            <dd>{template.category || emptyValue}</dd>
            <dt className={metaTermClass}>属性</dt>
            <dd>
              <AttributeBadges ids={template.attributeIds} empty={emptyValue} />
            </dd>
          </dl>
        </aside>
      </div>
    </div>
  );
};
