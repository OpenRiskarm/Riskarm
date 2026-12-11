import { PERSPECTIVE_TARGET_LABELS, PerspectiveTarget } from "@riskarm/shared";
import type React from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import {
  DetailSection,
  emptyValue,
  MarkdownOrEmpty,
} from "../../../shared/components/detail-section";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { ReferenceList } from "../../../shared/components/reference-list";
import { PageSkeleton } from "../../../shared/components/skeleton";
import {
  asideColumnClass,
  errorBoxClass,
  linkClass,
  mainWithAsideClass,
  metaListClass,
  metaTermClass,
} from "../../../shared/components/styles";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { formatDateTime } from "../../../shared/utils/date";
import { AttributeBadges } from "../../attributes/components/attribute-fields";
import { useAuth } from "../../auth/auth-context";
import { useTemplateQuery } from "../../templates/use-templates";
import { PerspectiveScope } from "../components/perspective-scope";
import { formatMethods } from "../format";
import { useDeletePerspectiveMutation, usePerspectiveQuery } from "../use-perspectives";

const BACK = { to: "/perspectives", label: "診断観点に戻る" };

export const PerspectiveDetailPage: React.FC = () => {
  const perspectiveId = Number(useParams<{ id: string }>().id);
  const navigate = useNavigate();
  const { user } = useAuth();
  const deleteAction = useConfirmDeleteAction();
  const { data: perspective, isLoading, error } = usePerspectiveQuery(perspectiveId);
  // 未設定（null）のときは id 0 で取得しない
  const { data: template } = useTemplateQuery(perspective?.defaultTemplateId ?? 0);
  const deleteMutation = useDeletePerspectiveMutation({ leavesPage: true });

  if (isLoading) {
    return <PageSkeleton aside actions />;
  }
  if (error || !perspective) {
    return <ErrorState error={error} notFoundMessage="診断観点が見つかりません。" back={BACK} />;
  }

  const templateId = perspective.defaultTemplateId;

  return (
    <div>
      <PageHeader
        title={perspective.title}
        breadcrumbs={[{ label: "診断観点", to: "/perspectives" }, { label: perspective.title }]}
        actions={
          // 削除済みの診断観点は管理者でも復元するまで操作させない
          !perspective.deleted && (
            <ButtonLink
              to={`/perspectives/${perspective.id}/edit`}
              variant="secondary"
              icon={ActionIcons.edit}
            >
              編集
            </ButtonLink>
          )
        }
        menuItems={
          !perspective.deleted && user?.isAdmin
            ? [
                deleteAction({
                  title: `診断観点「${perspective.title}」を削除してもよろしいですか？`,
                  pending: deleteMutation.isPending,
                  onConfirm: () =>
                    deleteMutation.mutate(perspective.id, {
                      onSuccess: () => navigate("/perspectives"),
                    }),
                }),
              ]
            : undefined
        }
      />

      {perspective.deleted && (
        <p role="status" className={`${errorBoxClass} mb-4`}>
          <strong>この診断観点は削除されています</strong>
          {perspective.deletedAt && (
            <span className="ml-2 text-sm">({formatDateTime(perspective.deletedAt)} に削除)</span>
          )}
        </p>
      )}

      {/* Finding・テンプレートの詳細画面と同じく、本文の横に属性をまとめる */}
      <div className={mainWithAsideClass}>
        <article className="flex min-w-0 flex-col gap-8">
          <DetailSection title="診断観点">
            <MarkdownOrEmpty content={perspective.description} />
          </DetailSection>
          <DetailSection title="確認方法">
            <MarkdownOrEmpty content={perspective.procedure} />
          </DetailSection>
          <DetailSection title="対策方法">
            <MarkdownOrEmpty content={perspective.remediation} />
          </DetailSection>
          <DetailSection title="参考文献">
            {perspective.references.length > 0 ? (
              <ReferenceList
                references={perspective.references}
                className="list-decimal pl-6 text-sm text-text-secondary"
              />
            ) : (
              emptyValue
            )}
          </DetailSection>
        </article>

        <aside aria-label="診断観点の情報" className={`${asideColumnClass} gap-6`}>
          <dl className={metaListClass}>
            <dt className={metaTermClass}>スコープ</dt>
            <dd>
              <PerspectiveScope domain={perspective.domain} />
            </dd>
            <dt className={metaTermClass}>分類</dt>
            <dd>{perspective.category || emptyValue}</dd>
            <dt className={metaTermClass}>対象</dt>
            <dd>{PERSPECTIVE_TARGET_LABELS[perspective.target]}</dd>
            {perspective.target === PerspectiveTarget.ENDPOINT && (
              <>
                <dt className={metaTermClass}>対象メソッド</dt>
                <dd>{formatMethods(perspective.appliesToMethods)}</dd>
              </>
            )}
            <dt className={metaTermClass}>属性</dt>
            <dd>
              <AttributeBadges ids={perspective.attributeIds} empty={emptyValue} />
            </dd>
            <dt className={metaTermClass}>既定のテンプレート</dt>
            <dd>
              {templateId === null ? (
                "-"
              ) : (
                <Link to={`/templates/${templateId}`} className={linkClass}>
                  {template?.title ?? `#${templateId}`}
                </Link>
              )}
            </dd>
            <dt className={metaTermClass}>表示順</dt>
            <dd className="tabular-nums">{perspective.sortOrder}</dd>
          </dl>
        </aside>
      </div>
    </div>
  );
};
