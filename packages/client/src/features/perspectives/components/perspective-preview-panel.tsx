import { PERSPECTIVE_TARGET_LABELS, PerspectiveTarget } from "@riskarm/shared";
import type React from "react";
import { useCallback } from "react";
import { emptyValue, MarkdownOrEmpty } from "../../../shared/components/detail-section";
import { findPanelLink } from "../../../shared/components/panel-link";
import { PreviewPanel, PreviewSection } from "../../../shared/components/preview-panel";
import type { PanelSiblings } from "../../../shared/components/side-panel";
import { metaListClass, metaTermClass } from "../../../shared/components/styles";
import { useUrlPanel } from "../../../shared/hooks/use-url-panel";
import { formatMethods } from "../format";
import { usePerspectiveQuery } from "../use-perspectives";
import { PerspectiveScope } from "./perspective-scope";

/** 一覧で開いている診断観点の id を URL の `?perspective=ID` に持つ */
export const PERSPECTIVE_PANEL_PARAM = "perspective";
const PERSPECTIVE_PANEL_PARAMS = [PERSPECTIVE_PANEL_PARAM] as const;

export function usePerspectivePanel() {
  const { values, open, close } = useUrlPanel(PERSPECTIVE_PANEL_PARAMS);
  return {
    id: values?.perspective ?? null,
    open: useCallback((id: number) => open({ perspective: id }), [open]),
    close,
  };
}

/** 一覧の横で診断観点の要点を見せるパネル。削除済みは編集させない */
export const PerspectivePreviewPanel: React.FC<{
  perspectiveId: number;
  onClose: () => void;
  siblings: PanelSiblings;
}> = ({ perspectiveId, onClose, siblings }) => {
  const query = usePerspectiveQuery(perspectiveId);
  const perspective = query.data;
  return (
    <PreviewPanel
      title={perspective?.title ?? "診断観点"}
      onClose={onClose}
      detailTo={perspective && `/perspectives/${perspective.id}`}
      editTo={
        perspective && !perspective.deleted ? `/perspectives/${perspective.id}/edit` : undefined
      }
      error={query.error}
      onRetry={() => query.refetch()}
      notFoundMessage="診断観点が見つかりません。"
      returnFocusTo={() => findPanelLink(PERSPECTIVE_PANEL_PARAM, perspectiveId)}
      siblings={siblings}
    >
      {perspective && (
        <div className="flex flex-col gap-6">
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
          </dl>
          <PreviewSection title="診断観点">
            <MarkdownOrEmpty content={perspective.description} />
          </PreviewSection>
          <PreviewSection title="確認方法">
            <MarkdownOrEmpty content={perspective.procedure} />
          </PreviewSection>
          <PreviewSection title="対策方法">
            <MarkdownOrEmpty content={perspective.remediation} />
          </PreviewSection>
        </div>
      )}
    </PreviewPanel>
  );
};
