import { templateDisplayTitle } from "@riskarm/shared";
import type React from "react";
import { useCallback } from "react";
import { MarkdownOrEmpty } from "../../../shared/components/detail-section";
import { FindingRiskTerms } from "../../../shared/components/finding-content/finding-overview";
import { findPanelLink } from "../../../shared/components/panel-link";
import { PreviewPanel, PreviewSection } from "../../../shared/components/preview-panel";
import type { PanelSiblings } from "../../../shared/components/side-panel";
import { metaListClass } from "../../../shared/components/styles";
import { useUrlPanel } from "../../../shared/hooks/use-url-panel";
import { useTemplateQuery } from "../use-templates";

/** 一覧で開いているテンプレートの id を URL の `?template=ID` に持つ */
export const TEMPLATE_PANEL_PARAM = "template";
const TEMPLATE_PANEL_PARAMS = [TEMPLATE_PANEL_PARAM] as const;

export function useTemplatePanel() {
  const { values, open, close } = useUrlPanel(TEMPLATE_PANEL_PARAMS);
  return {
    id: values?.template ?? null,
    open: useCallback((id: number) => open({ template: id }), [open]),
    close,
  };
}

/** 一覧の横でテンプレートの要点を見せるパネル */
export const TemplatePreviewPanel: React.FC<{
  templateId: number;
  onClose: () => void;
  siblings: PanelSiblings;
}> = ({ templateId, onClose, siblings }) => {
  const query = useTemplateQuery(templateId);
  const template = query.data;
  return (
    <PreviewPanel
      title={template ? templateDisplayTitle(template) : "テンプレート"}
      onClose={onClose}
      detailTo={template && `/templates/${template.id}`}
      // 削除済みのテンプレートは復元するまで編集させない
      editTo={template && !template.deleted ? `/templates/${template.id}/edit` : undefined}
      error={query.error}
      onRetry={() => query.refetch()}
      notFoundMessage="テンプレートが見つかりません。"
      returnFocusTo={() => findPanelLink(TEMPLATE_PANEL_PARAM, templateId)}
      siblings={siblings}
    >
      {template && (
        <div className="flex flex-col gap-6">
          <dl className={metaListClass}>
            <FindingRiskTerms finding={template} />
          </dl>
          <PreviewSection title="説明">
            <MarkdownOrEmpty content={template.description} />
          </PreviewSection>
          <PreviewSection title="対策方法">
            <MarkdownOrEmpty content={template.solutions} />
          </PreviewSection>
        </div>
      )}
    </PreviewPanel>
  );
};
