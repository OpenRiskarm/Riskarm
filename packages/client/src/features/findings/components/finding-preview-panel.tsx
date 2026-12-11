import type React from "react";
import { useCallback } from "react";
import { Link } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { ButtonLink } from "../../../shared/components/button";
import { MarkdownOrEmpty } from "../../../shared/components/detail-section";
import { useFindingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import {
  canEditFinding,
  FindingLocationList,
} from "../../../shared/components/finding-content/finding-overview";
import { FindingRefScope } from "../../../shared/components/finding-content/finding-ref-scope";
import { findPanelLink } from "../../../shared/components/panel-link";
import { PreviewPanel, PreviewSection } from "../../../shared/components/preview-panel";
import type { PanelSiblings } from "../../../shared/components/side-panel";
import { linkClass, metaListClass, metaTermClass } from "../../../shared/components/styles";
import { domainPaths } from "../../../shared/domain-outlet";
import { useUrlPanel } from "../../../shared/hooks/use-url-panel";
import { useAuth } from "../../auth/auth-context";
import { useFindingQuery } from "../use-findings";
import { FindingFlowLinks, SavedFindingLinksSection } from "./finding-links-section";
import { FindingMetaFields } from "./finding-meta-fields";

/** 一覧で開いている Finding の id を URL の `?finding=ID` に持つ */
export const FINDING_PANEL_PARAM = "finding";
const FINDING_PANEL_PARAMS = [FINDING_PANEL_PARAM] as const;

export function useFindingPanel() {
  const { values, open, close } = useUrlPanel(FINDING_PANEL_PARAMS);
  return {
    id: values?.finding ?? null,
    open: useCallback((id: number) => open({ finding: id }), [open]),
    close,
  };
}

/** 一覧の横で Finding の要点を見せるパネル。詳細画面・編集画面・報告書のプレビューへ移れる */
export const FindingPreviewPanel: React.FC<{
  findingId: number;
  onClose: () => void;
  siblings: PanelSiblings;
}> = ({ findingId, onClose, siblings }) => {
  const query = useFindingQuery(findingId);
  const { user } = useAuth();
  const finding = query.data;
  const displayTitle = useFindingDisplayTitle();

  return (
    <PreviewPanel
      title={finding ? displayTitle(finding) : "Finding"}
      onClose={onClose}
      detailTo={finding && `/findings/${finding.id}`}
      editTo={finding && canEditFinding(finding, user) ? `/findings/${finding.id}/edit` : undefined}
      error={query.error}
      onRetry={() => query.refetch()}
      notFoundMessage="Findingが見つかりません。"
      returnFocusTo={() => findPanelLink(FINDING_PANEL_PARAM, findingId)}
      siblings={siblings}
    >
      {finding && (
        <div className="flex flex-col gap-6">
          {finding.domain && (
            <dl className={metaListClass}>
              <dt className={metaTermClass}>ドメイン</dt>
              <dd>
                <Link to={domainPaths.findings(finding.domain.id)} className={linkClass}>
                  {finding.domain.name}
                </Link>
              </dd>
            </dl>
          )}
          {!finding.deleted && (
            <ButtonLink
              to={`/findings/${finding.id}/report`}
              variant="secondary"
              size="sm"
              outline
              icon={ActionIcons.preview}
              className="self-start"
            >
              報告書のプレビュー
            </ButtonLink>
          )}
          <FindingMetaFields finding={finding} />
          <PreviewSection title="発生箇所">
            <FindingLocationList locations={finding.locations} />
          </PreviewSection>
          {finding.flows.length > 0 && (
            <PreviewSection title="遷移フロー">
              <FindingFlowLinks domainId={finding.domainId} flows={finding.flows} />
            </PreviewSection>
          )}
          <PreviewSection title="関連する診断項目・認可">
            <SavedFindingLinksSection finding={finding} />
          </PreviewSection>
          <PreviewSection title="説明">
            <FindingRefScope domainId={finding.domainId}>
              <MarkdownOrEmpty content={finding.description} />
            </FindingRefScope>
          </PreviewSection>
        </div>
      )}
    </PreviewPanel>
  );
};
