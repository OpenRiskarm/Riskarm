import type { TemplateRevisionSnapshot } from "@riskarm/shared";
import type React from "react";
import { useParams } from "react-router";
import { DeletedBadge } from "../../../shared/components/badge";
import { ErrorState } from "../../../shared/components/error-state";
import { findingContentRevisionFields } from "../../../shared/components/finding-content/revision-fields";
import { PageHeader } from "../../../shared/components/page-header";
import type { RevisionField } from "../../../shared/components/revision-history/revision-fields";
import { RevisionHistory } from "../../../shared/components/revision-history/revision-history";
import {
  RevisionEditLink,
  revisionEditPath,
} from "../../../shared/components/revision-history/revision-restore";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { useAttributesLoadError } from "../../attributes/components/attribute-fields";
import { useAttributeNames } from "../../attributes/use-attributes";
import { useTemplateQuery } from "../use-templates";

type Snapshot = TemplateRevisionSnapshot;

const content = findingContentRevisionFields<Snapshot>();

export const TemplateHistoryPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const templateId = Number(id);
  const { data: template, isLoading, error } = useTemplateQuery(templateId);
  const attributeName = useAttributeNames();
  const attributesError = useAttributesLoadError();

  if (isLoading) {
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

  // 詳細画面の本文の並びに、右の列の分類と属性を続ける
  const fields: RevisionField<Snapshot>[] = [
    content.title,
    content.notFound,
    content.severity,
    content.feasibility,
    content.severityReason,
    content.feasibilityReason,
    content.description,
    content.reproductionSteps,
    content.solutions,
    content.otherRemarks,
    content.references,
    {
      kind: "value",
      key: "category",
      label: "分類",
      value: (s) => s.category,
      render: (s) => s.category || "-",
    },
    {
      kind: "list",
      key: "attributeIds",
      label: "属性",
      items: (s) => s.attributeIds.map((id) => ({ key: String(id), label: attributeName(id) })),
    },
    {
      kind: "value",
      key: "deleted",
      label: "削除",
      value: (s) => s.deleted,
      render: (s) => (s.deleted ? <DeletedBadge /> : "-"),
    },
  ];
  // 削除は編集画面で変えない
  const editableKeys = fields.map((field) => field.key).filter((key) => key !== "deleted");

  return (
    <div>
      <PageHeader
        title={`テンプレートの更新履歴: ${template.title}`}
        breadcrumbs={[
          { label: "テンプレート", to: "/templates" },
          { label: template.title, to: `/templates/${template.id}` },
          { label: "更新履歴" },
        ]}
        notice={attributesError}
      />
      <RevisionHistory
        apiPath={`/api/templates/${template.id}`}
        fields={fields}
        // 削除済みのテンプレートは復元するまで編集させない
        restoreActions={
          template.deleted
            ? undefined
            : (version, laterChanges) => (
                <RevisionEditLink
                  to={revisionEditPath(`/templates/${template.id}/edit`, version)}
                  laterChanges={laterChanges}
                  fields={editableKeys}
                >
                  v{version} の内容で編集
                </RevisionEditLink>
              )
        }
      />
    </div>
  );
};
