import { FileArchive } from "lucide-react";
import type React from "react";
import { useEffect } from "react";
import { useParams } from "react-router";
import { findingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import { fetchFindingReportMarkdownApi, fetchFindingReportPdfApi } from "../api";
import { FindingReportBlock } from "../components/finding-report-block";
import { ReportLeftoverWarning } from "../components/report-leftover-warning";
import { ReportPaper } from "../components/report-paper";
import { ReportError, ReportLoading } from "../components/report-status";
import { ReportToolbar } from "../components/report-toolbar";
import { ReportRoot } from "../components/report-ui";
import { markdownArchiveSource, useFindingReportQuery } from "../use-reports";

import "../styles/report-print.css";

export const FindingReportPreviewPage: React.FC = () => {
  const { findingId } = useParams<{ findingId: string }>();
  const id = Number(findingId);

  const { data: reportData, isLoading, error, refetch, isFetching } = useFindingReportQuery(id);
  const back = { to: `/findings/${id}`, label: "Findingの詳細に戻る" };

  const findingTitle =
    reportData && findingDisplayTitle(reportData.finding, reportData.settings.notFoundPrefix);
  useEffect(() => {
    if (reportData?.title && findingTitle) {
      document.title = `${findingTitle} - ${reportData.title}`;
    }
  }, [reportData?.title, findingTitle]);

  if (isLoading) {
    return <ReportLoading screen="finding" />;
  }

  if (error || !reportData) {
    return (
      <ReportError
        error={error}
        notFoundMessage="Findingが見つかりません。"
        back={back}
        notFoundBack={{ to: "/findings", label: "Findingに戻る" }}
        onRetry={() => refetch()}
        retrying={isFetching}
      />
    );
  }

  const { finding, settings, title } = reportData;

  return (
    <ReportRoot>
      <ReportToolbar
        title={`${findingTitle} (${title})`}
        pdf={{
          fetchFile: () => fetchFindingReportPdfApi(id),
          filename: `${findingTitle}_${title}.pdf`,
        }}
        files={[
          {
            label: "Markdown（zip）",
            icon: FileArchive,
            source: markdownArchiveSource(
              () => fetchFindingReportMarkdownApi(id),
              `${findingTitle}_${title}.zip`,
            ),
          },
        ]}
        back={back}
      />
      <ReportLeftoverWarning findings={[finding]} notFoundPrefix={settings.notFoundPrefix} />

      <ReportPaper header={settings}>
        <FindingReportBlock finding={finding} index={1} notFoundPrefix={settings.notFoundPrefix} />
      </ReportPaper>
    </ReportRoot>
  );
};
