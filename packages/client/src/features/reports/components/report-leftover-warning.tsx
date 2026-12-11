import { findFindingRefs, type ReportSection } from "@riskarm/shared";
import { TriangleAlert } from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import { Link } from "react-router";
import { findingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import { canEditFinding } from "../../../shared/components/finding-content/finding-overview";
import { hasLeftoverInMarkdown } from "../../../shared/components/markdown-editor/leftover-in-markdown";
import { hasLeftoverMarker } from "../../../shared/components/markdown-editor/leftover-markers";
import { linkClass, warningBoxClass } from "../../../shared/components/styles";
import { useAuth } from "../../auth/auth-context";
import type { ReportFinding } from "../types";
import { REPORT_PAPER_WIDTH } from "./report-ui";

/** 報告書に出る Markdown の欄。未検出の Finding は被害度・実現度の理由と対策方法を載せない（finding-report-block.tsx） */
function printedMarkdownFields(finding: ReportFinding): string[] {
  return [
    finding.description,
    ...finding.reproductionSteps,
    finding.otherRemarks,
    ...(finding.notFound
      ? []
      : [finding.severityReason, finding.feasibilityReason, finding.solutions]),
  ];
}

/** 報告書に出る欄だけを見る */
export function findingHasLeftover(finding: ReportFinding): boolean {
  const plain = [
    finding.title,
    ...finding.references.flatMap((r) => [r.title, r.publisher ?? "", r.url]),
  ];
  return (
    printedMarkdownFields(finding).some(hasLeftoverInMarkdown) || plain.some(hasLeftoverMarker)
  );
}

export function sectionsHaveLeftover(sections: readonly ReportSection[]): boolean {
  return sections.some(
    (s) => s.kind === "text" && (hasLeftoverMarker(s.title) || hasLeftoverInMarkdown(s.body)),
  );
}

type WarnedFinding = ReportFinding & { deleted?: boolean };

interface ReportLeftoverWarningProps {
  /** deleted はドメインの報告書では省く（削除済みの Finding を含まない） */
  findings: readonly WarnedFinding[];
  notFoundPrefix: string;
  /** ドメインの報告書の構成。文章に穴埋めの記号が残っていれば設定の画面へのリンクを出す */
  sections?: { items: readonly ReportSection[]; settingsTo: string };
  /**
   * 報告書にない Finding（削除済み・別のドメイン）への参照も示す。ドメインの報告書だけで指定する。
   * Finding 単体の報告書は他の Finding を含まないので、参照はすべてラベルの文字になる
   */
  checkFindingRefs?: boolean;
}

/** テンプレートの穴埋めの記号と、リンクにならない参照の警告。画面のプレビューだけに出し、印刷・PDF・Markdown には含めない */
export const ReportLeftoverWarning: React.FC<ReportLeftoverWarningProps> = ({
  findings,
  notFoundPrefix,
  sections,
  checkFindingRefs = false,
}) => {
  const leftFindings = findings.filter(findingHasLeftover);
  const leftSections = sections && sectionsHaveLeftover(sections.items);

  // 参照の判定は描画と同じく marked で字句解析するので、報告書の内容が変わったときだけ行う
  const sectionItems = sections?.items;
  const { refFindings, refSections } = useMemo(() => {
    if (!checkFindingRefs) return { refFindings: [], refSections: false };
    const reportIds = new Set(findings.map((finding) => finding.id));
    const hasMissingRef = (markdown: string) =>
      findFindingRefs(markdown).some((ref) => !reportIds.has(ref.id));
    return {
      refFindings: findings.filter((finding) => printedMarkdownFields(finding).some(hasMissingRef)),
      refSections: !!sectionItems?.some((s) => s.kind === "text" && hasMissingRef(s.body)),
    };
  }, [findings, sectionItems, checkFindingRefs]);

  if (leftFindings.length === 0 && !leftSections && refFindings.length === 0 && !refSections) {
    return null;
  }
  return (
    <div
      role="status"
      className={`${warningBoxClass} ${REPORT_PAPER_WIDTH} mx-auto mt-6 flex items-start gap-3 text-sm text-warning-text print:hidden`}
    >
      <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="flex flex-col gap-3">
        <WarningGroup
          heading="テンプレートの穴埋めの記号が残っています"
          findings={leftFindings}
          sectionsTo={leftSections ? sections.settingsTo : undefined}
          notFoundPrefix={notFoundPrefix}
        />
        <WarningGroup
          heading="報告書にないFindingへの参照があります"
          findings={refFindings}
          sectionsTo={refSections ? sections?.settingsTo : undefined}
          notFoundPrefix={notFoundPrefix}
        />
      </div>
    </div>
  );
};

/** 見出しと、直す場所（Finding の編集・詳細、報告書の構成）へのリンクの一覧。直す場所が無ければ出さない */
const WarningGroup: React.FC<{
  heading: string;
  findings: readonly WarnedFinding[];
  sectionsTo: string | undefined;
  notFoundPrefix: string;
}> = ({ heading, findings, sectionsTo, notFoundPrefix }) => {
  const { user } = useAuth();
  const count = findings.length + (sectionsTo ? 1 : 0);
  if (count === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="font-semibold">
        {heading}（{count}件）
      </p>
      <ul className="flex flex-col gap-1">
        {findings.map((finding) => (
          <li key={finding.id}>
            <Link
              to={
                canEditFinding({ ...finding, deleted: finding.deleted ?? false }, user)
                  ? `/findings/${finding.id}/edit`
                  : `/findings/${finding.id}`
              }
              className={linkClass}
            >
              {findingDisplayTitle(finding, notFoundPrefix)}
            </Link>
          </li>
        ))}
        {sectionsTo && (
          <li>
            <Link to={sectionsTo} className={linkClass}>
              報告書の構成の文章
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
};
