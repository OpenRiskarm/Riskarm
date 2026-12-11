import { Sheet } from "lucide-react";
import type React from "react";
import { Outlet, useNavigate, useParams } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { errorBoxClass, fillColumnClass, linkClass } from "../../../shared/components/styles";
import {
  type DomainOutletContext,
  domainBreadcrumbs,
  domainPaths,
  domainTabs,
} from "../../../shared/domain-outlet";
import { formatDateRange, formatDateTime } from "../../../shared/utils/date";
import { DOMAIN_ACTION_LABELS, DomainDetailSkeleton } from "../components/domain-detail-skeleton";
import { useDeleteDomainAction } from "../use-delete-domain-action";
import { useDomainQuery } from "../use-domains";

/** ドメイン詳細の見出し・操作・タブ。中身は子ルートが Outlet に描く */
export const DomainDetailLayout: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const domainId = Number.parseInt(id || "", 10);
  const { data: domain, isLoading, error } = useDomainQuery(domainId);
  const deleteAction = useDeleteDomainAction(domain ?? { id: domainId, name: "" }, () =>
    navigate("/domains"),
  );

  if (isLoading) return <DomainDetailSkeleton />;

  if (error || !domain) {
    return (
      <ErrorState
        error={error}
        notFoundMessage="ドメインが見つかりません。"
        back={{ to: "/domains", label: "ドメインに戻る" }}
      />
    );
  }

  return (
    <div className={fillColumnClass}>
      <PageHeader
        title={domain.name}
        breadcrumbs={domainBreadcrumbs(domain, null)}
        meta={
          <>
            {domain.url && (
              <a
                href={domain.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`${domain.url}（新しいタブで開く）`}
                className={`${linkClass} break-all`}
              >
                {domain.url}
              </a>
            )}
            <span className="flex gap-2">
              診断期間
              <span className="text-text-primary tabular-nums">
                {formatDateRange(domain.startDate, domain.endDate)}
              </span>
            </span>
          </>
        }
        // 削除済みドメインはサーバーが更新を受け付けないので、編集系の導線は出さない
        actions={
          !domain.deleted && (
            <>
              <ButtonLink
                to={domainPaths.edit(domain.id)}
                variant="secondary"
                icon={ActionIcons.edit}
              >
                {DOMAIN_ACTION_LABELS.edit}
              </ButtonLink>
              <ButtonLink
                to={domainPaths.vulnerabilities(domain.id)}
                variant="secondary"
                icon={Sheet}
              >
                {DOMAIN_ACTION_LABELS.vulnerabilities}
              </ButtonLink>
              <ButtonLink
                to={domainPaths.report(domain.id)}
                variant="secondary"
                icon={ActionIcons.preview}
              >
                {DOMAIN_ACTION_LABELS.report}
              </ButtonLink>
            </>
          )
        }
        menuItems={!domain.deleted && deleteAction ? [deleteAction] : undefined}
        notice={
          domain.deleted && (
            <p role="status" className={errorBoxClass}>
              <strong>このドメインは削除されています</strong>
              {domain.deletedAt && (
                <span className="ml-2 text-sm">({formatDateTime(domain.deletedAt)} に削除)</span>
              )}
            </p>
          )
        }
        tabs={domainTabs(domain.id)}
      />
      <Outlet context={{ domain } satisfies DomainOutletContext} />
    </div>
  );
};
