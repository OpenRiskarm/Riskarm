import { findingNumberLabel, reportFindingRefTexts } from "@riskarm/shared";
import { FileArchive } from "lucide-react";
import type React from "react";
import { useEffect, useMemo } from "react";
import { useParams } from "react-router";
import { domainPaths } from "../../../shared/domain-outlet";
import { fetchDomainReportMarkdownApi, fetchDomainReportPdfApi } from "../api";
import { FindingReportBlock } from "../components/finding-report-block";
import { hasAppendixContent, ReportAppendix } from "../components/report-appendix";
import { ReportLeftoverWarning } from "../components/report-leftover-warning";
import { ReportPaper } from "../components/report-paper";
import { ReportError, ReportLoading } from "../components/report-status";
import { ReportSummary } from "../components/report-summary";
import { ReportTextSection } from "../components/report-text-section";
import { ReportToolbar } from "../components/report-toolbar";
import { ReportFindingRefContext, ReportRoot } from "../components/report-ui";
import { REPORT_FRONT_MATTER } from "../layouts";
import type { FullReportData } from "../types";
import { markdownArchiveSource, useDomainReportQuery } from "../use-reports";

import "../styles/report-print.css";

export const FullReportPreviewPage: React.FC = () => {
  const { domainId } = useParams<{ domainId: string }>();
  const id = Number(domainId);

  const { data: reportData, isLoading, error, refetch, isFetching } = useDomainReportQuery(id);
  const back = { to: domainPaths.overview(id), label: "ドメインの詳細に戻る" };
  const resolveFindingRef = useMemo(() => {
    if (!reportData) return undefined;
    const texts = reportFindingRefTexts(reportData.findings);
    return (findingId: number) => {
      const text = texts.get(findingId);
      return text === undefined ? undefined : { href: `#finding-${findingId}`, text };
    };
  }, [reportData]);

  useEffect(() => {
    if (reportData?.title) {
      document.title = reportData.title;
    }
  }, [reportData?.title]);

  if (isLoading) {
    return <ReportLoading screen="domain" />;
  }

  if (error || !reportData) {
    return (
      <ReportError
        error={error}
        notFoundMessage="ドメインが見つかりません。"
        back={back}
        notFoundBack={{ to: "/domains", label: "ドメインに戻る" }}
        onRetry={() => refetch()}
        retrying={isFetching}
      />
    );
  }

  const { title, config } = reportData;
  const FrontMatter = REPORT_FRONT_MATTER[config.layout];

  return (
    <ReportRoot>
      <ReportFindingRefContext value={resolveFindingRef}>
        <ReportToolbar
          title={title}
          pdf={{ fetchFile: () => fetchDomainReportPdfApi(id), filename: `${title}.pdf` }}
          files={[
            {
              label: "Markdown（zip）",
              icon: FileArchive,
              source: markdownArchiveSource(() => fetchDomainReportMarkdownApi(id), `${title}.zip`),
            },
          ]}
          back={back}
          settingsTo={domainPaths.reportSettings(id)}
        />
        <ReportLeftoverWarning
          findings={reportData.findings}
          notFoundPrefix={reportData.settings.notFoundPrefix}
          sections={{ items: config.sections, settingsTo: domainPaths.reportSettings(id) }}
          checkFindingRefs
        />
        {FrontMatter && <FrontMatter report={reportData} />}
        {renderSections(reportData)}
      </ReportFindingRefContext>
    </ReportRoot>
  );
};

/**
 * 構成の順に紙面を組む。付録は横向きの紙面にし、付録以外の続くセクションは 1 枚の縦の紙面にまとめる。
 * 縦と横の切り替えでは名前付きの @page が変わるので、印刷ではそこで改ページされる
 */
function renderSections(report: FullReportData): React.ReactNode[] {
  const { domain, findings, settings, title, appendix } = report;
  const found = findings.filter((f) => !f.notFound);
  const notFound = findings.filter((f) => f.notFound);

  const papers: React.ReactNode[] = [];
  let portrait: React.ReactNode[] = [];
  const flushPortrait = () => {
    if (portrait.length > 0) {
      papers.push(
        <ReportPaper key={`paper-${papers.length}`} header={settings}>
          {portrait}
        </ReportPaper>,
      );
    }
    portrait = [];
  };

  const hasAppendix = appendix !== null && hasAppendixContent(appendix);
  const hasSectionContent = (section: FullReportData["config"]["sections"][number]) =>
    section.kind === "findings"
      ? findings.length > 0
      : section.kind === "appendix"
        ? section.enabled && hasAppendix
        : true;
  const continued = new Set<number>();
  const collectContinuation = (index: number) => {
    const content: React.ReactNode[] = [];
    for (let i = index + 1; i < report.config.sections.length; i++) {
      const next = report.config.sections[i];
      if (!next) break;
      if (!hasSectionContent(next)) continue;
      if (next.kind !== "text" || next.pageBreakBefore) break;
      continued.add(i);
      content.push(<ReportTextSection key={`text-${i}`} section={next} />);
    }
    return content;
  };
  report.config.sections.forEach((section, index) => {
    if (continued.has(index) || !hasSectionContent(section)) return;
    switch (section.kind) {
      case "summary":
        flushPortrait();
        papers.push(
          <ReportSummary
            key="summary"
            header={settings}
            linkFindings={report.config.sections.some((item) => item.kind === "findings")}
            continuation={collectContinuation(index)}
            title={report.config.layout === "cover" ? undefined : title}
            domain={domain}
            findings={found}
            notFoundFindings={notFound}
            notFoundPrefix={settings.notFoundPrefix}
          />,
        );
        break;
      case "findings": {
        flushPortrait();
        // 未検出は一覧表と同じく1始まりで採番する。通し番号にすると目次の番号と詳細の番号が食い違う
        const all = [...found, ...notFound];
        const continuation = collectContinuation(index);
        for (const group of [found, notFound]) {
          papers.push(
            ...group.map((finding, i) => (
              <ReportPaper
                key={`finding-${finding.id}`}
                header={settings}
                context={findingNumberLabel(finding.notFound, String(i + 1).padStart(2, "0"))}
              >
                <FindingReportBlock
                  key={finding.id}
                  finding={finding}
                  index={i + 1}
                  notFoundPrefix={settings.notFoundPrefix}
                />
                {finding === all.at(-1) && continuation}
              </ReportPaper>
            )),
          );
        }
        break;
      }
      case "appendix":
        if (appendix) {
          flushPortrait();
          papers.push(
            // 画面の遷移フローは参照をラベルの文字で表示するので、付録でも解決しない
            <ReportFindingRefContext key="appendix" value={undefined}>
              <ReportAppendix appendix={appendix} header={settings} />
            </ReportFindingRefContext>,
          );
        }
        break;
      case "text":
        // biome-ignore lint/suspicious/noArrayIndexKey: 文章は id を持たず、紙面は状態を持たないので位置で足りる
        portrait.push(<ReportTextSection key={`text-${index}`} section={section} />);
        break;
    }
  });
  flushPortrait();
  return papers;
}
