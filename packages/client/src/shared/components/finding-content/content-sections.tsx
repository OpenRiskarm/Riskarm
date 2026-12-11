import type { FindingResponse } from "@riskarm/shared";
import type React from "react";
import { renderStepMarkdown } from "../../utils/markdown";
import { DetailSection, emptyValue, MarkdownOrEmpty } from "../detail-section";
import { MarkdownViewer } from "../markdown-viewer";
import { ReferenceList } from "../reference-list";
import { StepList } from "../step-list";

export interface FindingContentSectionsProps {
  content: Pick<
    FindingResponse,
    | "notFound"
    | "severityReason"
    | "feasibilityReason"
    | "description"
    | "reproductionSteps"
    | "solutions"
    | "otherRemarks"
    | "references"
  >;
  /** 評価の理由と説明の間に置く節（Finding の発生箇所など） */
  children?: React.ReactNode;
}

/**
 * Finding とテンプレートの詳細の本文。未検出の評価の理由と対策方法は報告書に出ないので、ここでも出さない。
 * 再現手順は空の手順を除いて出す（保存済みの内容には [""] と [] の両方がある）
 */
export const FindingContentSections: React.FC<FindingContentSectionsProps> = ({
  content,
  children,
}) => {
  const steps = content.reproductionSteps.filter((step) => step.trim() !== "");
  return (
    <>
      {!content.notFound && (
        <div className="grid grid-cols-2 gap-6">
          <DetailSection title="被害度の理由">
            <MarkdownOrEmpty content={content.severityReason} />
          </DetailSection>
          <DetailSection title="実現度の理由">
            <MarkdownOrEmpty content={content.feasibilityReason} />
          </DetailSection>
        </div>
      )}
      {children}
      <DetailSection title="説明">
        <MarkdownOrEmpty content={content.description} />
      </DetailSection>
      <DetailSection title="再現手順">
        {steps.length > 0 ? (
          <StepList steps={steps}>
            {(step) => <MarkdownViewer content={step} render={renderStepMarkdown} />}
          </StepList>
        ) : (
          emptyValue
        )}
      </DetailSection>
      {!content.notFound && (
        <DetailSection title="対策方法">
          <MarkdownOrEmpty content={content.solutions} />
        </DetailSection>
      )}
      <DetailSection title="補足">
        <MarkdownOrEmpty content={content.otherRemarks} />
      </DetailSection>
      <DetailSection title="参考文献">
        {content.references.length > 0 ? (
          <ReferenceList
            references={content.references}
            className="list-decimal pl-6 text-sm text-text-secondary"
          />
        ) : (
          emptyValue
        )}
      </DetailSection>
    </>
  );
};
