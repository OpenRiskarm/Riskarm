import {
  AuthzTarget,
  type FindingRevisionSnapshot,
  findingLocationKey,
  findingWorkflowFields,
} from "@riskarm/shared";
import type React from "react";
import { useParams } from "react-router";
import { DeletedBadge } from "../../../shared/components/badge";
import { ErrorState } from "../../../shared/components/error-state";
import { useFindingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import { canEditFinding } from "../../../shared/components/finding-content/finding-overview";
import { formatLocation } from "../../../shared/components/finding-content/location-format";
import { findingContentRevisionFields } from "../../../shared/components/finding-content/revision-fields";
import { StatusBadge } from "../../../shared/components/finding-content/status-badge";
import { PageHeader } from "../../../shared/components/page-header";
import type { RevisionField } from "../../../shared/components/revision-history/revision-fields";
import { RevisionHistory } from "../../../shared/components/revision-history/revision-history";
import {
  RevisionEditLink,
  revisionEditPath,
} from "../../../shared/components/revision-history/revision-restore";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { domainBreadcrumbs } from "../../../shared/domain-outlet";
import { useAuth } from "../../auth/auth-context";
import { TestItemTargetText } from "../components/finding-links-dialog";
import { useFindingQuery } from "../use-findings";

type Snapshot = FindingRevisionSnapshot;

/** 担当者・レビュアー。id が残っていて名前が無いのは削除されたユーザー */
const userLabel = (id: number | null, user: Snapshot["assignedUser"]) =>
  id === null ? "未割当" : (user?.username ?? "削除されたユーザー");

const withDeleted = (label: React.ReactNode, deleted: boolean) => (
  <>
    {label}
    {deleted && (
      <>
        {" "}
        <DeletedBadge />
      </>
    )}
  </>
);

const content = findingContentRevisionFields<Snapshot>();

// 詳細画面と同じ並び。進捗・担当・削除は最後に置く
const FIELDS: RevisionField<Snapshot>[] = [
  content.title,
  content.notFound,
  content.severity,
  content.feasibility,
  content.severityReason,
  content.feasibilityReason,
  {
    kind: "list",
    key: "locations",
    label: "発生箇所",
    // 表示名は別のエンドポイントで同じになり得るので、保存の重複判定と同じキーで見分ける
    items: (s) =>
      s.locations.map((location) => ({
        key: findingLocationKey({
          endpointId: location.endpointId,
          parameter: location.parameter,
          roleId: location.role?.id ?? null,
          target: location.role?.target ?? AuthzTarget.OWN,
        }),
        label: <span className="font-mono">{formatLocation(location)}</span>,
      })),
  },
  {
    kind: "list",
    key: "flowIds",
    label: "遷移フロー",
    items: (s) =>
      s.flows.map((flow) => ({
        key: String(flow.id),
        label: withDeleted(flow.name, flow.deleted),
      })),
  },
  {
    kind: "list",
    key: "testItemIds",
    label: "診断項目",
    items: (s) =>
      s.testItems.map((item) => ({
        key: String(item.id),
        // 診断項目のタブや関連する診断項目の一覧と同じ書き方にする
        label: withDeleted(
          <>
            {item.perspective.title} × <TestItemTargetText item={item} />
          </>,
          item.deleted,
        ),
      })),
  },
  content.description,
  content.reproductionSteps,
  content.solutions,
  content.otherRemarks,
  content.references,
  {
    kind: "value",
    key: "status",
    label: "進捗",
    value: (s) => s.status,
    render: (s) => <StatusBadge status={s.status} />,
  },
  {
    kind: "value",
    key: "assignedUserId",
    label: "担当者",
    value: (s) => s.assignedUserId,
    render: (s) => userLabel(s.assignedUserId, s.assignedUser),
  },
  {
    kind: "value",
    key: "reviewerUserId",
    label: "レビュアー",
    value: (s) => s.reviewerUserId,
    render: (s) => userLabel(s.reviewerUserId, s.reviewerUser),
  },
  {
    kind: "value",
    key: "deleted",
    label: "削除",
    value: (s) => s.deleted,
    render: (s) => (s.deleted ? <DeletedBadge /> : "-"),
  },
];

// 編集画面の項目。進捗・担当者・レビュアー・削除は編集画面で変えない
const EDITABLE_KEYS = FIELDS.map((field) => field.key).filter(
  (key) => !(findingWorkflowFields as readonly string[]).includes(key),
);

export const FindingHistoryPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const findingId = Number.parseInt(id || "", 10);
  const { user } = useAuth();
  const { data: finding, isLoading, error } = useFindingQuery(findingId);
  const displayTitle = useFindingDisplayTitle();

  if (isLoading) {
    return <PageSkeleton aside />;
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

  const title = displayTitle(finding);
  return (
    <div>
      <PageHeader
        title={`Findingの更新履歴: ${title}`}
        breadcrumbs={domainBreadcrumbs(
          { id: finding.domainId, name: finding.domain?.name },
          "findings",
          { label: title, to: `/findings/${finding.id}` },
          { label: "更新履歴" },
        )}
      />
      <RevisionHistory
        apiPath={`/api/findings/${finding.id}`}
        fields={FIELDS}
        workflowFields={findingWorkflowFields}
        restoreActions={
          canEditFinding(finding, user)
            ? (version, laterChanges) => (
                <RevisionEditLink
                  to={revisionEditPath(`/findings/${finding.id}/edit`, version)}
                  laterChanges={laterChanges}
                  fields={EDITABLE_KEYS}
                >
                  v{version} の内容で編集
                </RevisionEditLink>
              )
            : undefined
        }
      />
    </div>
  );
};
